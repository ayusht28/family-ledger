// All reads and writes to Firestore live here, so the UI code never has to
// know collection paths or field names.
//
// Data layout:
//   families/{familyCode}                     → { members: {uid: name}, memberIds: [uid], monthlyBudget, createdBy, createdAt }
//   families/{familyCode}/entries/{entryId}   → one expense or money-received record
//   families/{familyCode}/messages/{messageId}→ one chat message (or an "entry added" notice)

import {
  doc,
  collection,
  setDoc,
  updateDoc,
  getDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  arrayUnion,
  serverTimestamp,
  writeBatch,
  deleteField,
} from "firebase/firestore";
import { database } from "./firebase.js";

// No 0/O/1/I/L — Mom will be reading this code aloud or typing it in.
const FAMILY_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const FAMILY_CODE_LENGTH = 8;
const CHAT_HISTORY_LIMIT = 300;

function familyDocument(familyCode) {
  return doc(database, "families", familyCode);
}

function entriesCollection(familyCode) {
  return collection(database, "families", familyCode, "entries");
}

function messagesCollection(familyCode) {
  return collection(database, "families", familyCode, "messages");
}

/** Normalises whatever the user typed ("ab cd-23 xy") into a clean code. */
export function cleanFamilyCode(typedCode) {
  return (typedCode || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function generateFamilyCode() {
  const randomValues = crypto.getRandomValues(new Uint32Array(FAMILY_CODE_LENGTH));
  return Array.from(randomValues, (value) => FAMILY_CODE_ALPHABET[value % FAMILY_CODE_ALPHABET.length]).join("");
}

/** Creates a brand-new family with the current user as its first member. */
export async function createFamily(currentUser, displayName) {
  const familyCode = generateFamilyCode();
  await setDoc(familyDocument(familyCode), {
    createdBy: currentUser.uid,
    createdAt: serverTimestamp(),
    memberIds: [currentUser.uid],
    members: { [currentUser.uid]: displayName },
    monthlyBudget: 0,
  });
  return familyCode;
}

/**
 * Adds the current user to an existing family.
 * We can't read the family before joining (the security rules only let members read),
 * so we try the update directly: if the code is wrong, Firestore says "not found".
 */
export async function joinFamily(currentUser, familyCode, displayName) {
  try {
    await updateDoc(familyDocument(familyCode), {
      memberIds: arrayUnion(currentUser.uid),
      [`members.${currentUser.uid}`]: displayName,
    });
  } catch (joinError) {
    if (joinError.code === "not-found" || joinError.code === "permission-denied") {
      throw new Error("That family code doesn't exist. Check it and try again.");
    }
    throw joinError;
  }
}

/** True if this phone is still a member of the saved family (e.g. after a reinstall). */
export async function isStillMember(currentUser, familyCode) {
  try {
    const snapshot = await getDoc(familyDocument(familyCode));
    return snapshot.exists() && (snapshot.data().memberIds || []).includes(currentUser.uid);
  } catch (readError) {
    // Rules deny reads to non-members, so "permission-denied" means we were removed
    // (or the app was reinstalled and got a new ID). Anything else is likely just
    // being offline — assume we're fine and let the live listeners catch up.
    return readError.code !== "permission-denied";
  }
}

export function watchFamily(familyCode, onChange, onError) {
  return onSnapshot(
    familyDocument(familyCode),
    (snapshot) => onChange(snapshot.exists() ? snapshot.data() : null),
    onError,
  );
}

/** Live list of entries for one month, e.g. monthKey "2026-10". */
export function watchEntriesForMonth(familyCode, monthKey, onChange, onError) {
  // Dates are stored as "YYYY-MM-DD" strings, so a simple string range selects the month.
  const monthQuery = query(
    entriesCollection(familyCode),
    where("spentOn", ">=", `${monthKey}-01`),
    where("spentOn", "<=", `${monthKey}-31`),
    orderBy("spentOn", "desc"),
  );
  return onSnapshot(
    monthQuery,
    (snapshot) => {
      const entries = snapshot.docs.map((entrySnapshot) => ({
        id: entrySnapshot.id,
        ...entrySnapshot.data({ serverTimestamps: "estimate" }),
      }));
      onChange(entries);
    },
    onError,
  );
}

export function watchMessages(familyCode, onChange, onError) {
  const recentMessagesQuery = query(messagesCollection(familyCode), orderBy("createdAt", "desc"), limit(CHAT_HISTORY_LIMIT));
  return onSnapshot(
    recentMessagesQuery,
    (snapshot) => {
      // "estimate" so a message we just sent shows immediately with a local time,
      // instead of jumping around once the server timestamp arrives.
      const newestFirst = snapshot.docs.map((messageSnapshot) => ({
        id: messageSnapshot.id,
        ...messageSnapshot.data({ serverTimestamps: "estimate" }),
      }));
      onChange(newestFirst.reverse());
    },
    onError,
  );
}

/**
 * Saves an expense (or money received) AND posts a small card in the chat,
 * in one atomic batch — so Mom sees it in the chat and can react to it.
 *
 * Returns immediately with the new IDs (so the UI can offer "Undo") plus a
 * `saved` promise. Why not just await: with the offline cache, the write shows
 * up on screen instantly but the promise only settles once the server confirms,
 * which can take minutes on a bad connection.
 */
export function addEntry(familyCode, currentUser, myName, entryFields) {
  const batch = writeBatch(database);
  const newEntryReference = doc(entriesCollection(familyCode));
  const linkedMessageReference = doc(messagesCollection(familyCode));

  batch.set(newEntryReference, {
    type: entryFields.type, // "spent" or "received"
    amount: entryFields.amount,
    category: entryFields.category,
    note: entryFields.note,
    spentOn: entryFields.spentOn,
    createdBy: currentUser.uid,
    createdByName: myName,
    createdAt: serverTimestamp(),
    linkedMessageId: linkedMessageReference.id,
  });

  batch.set(linkedMessageReference, {
    kind: "entry",
    entryType: entryFields.type,
    amount: entryFields.amount,
    category: entryFields.category,
    text: entryFields.note,
    senderId: currentUser.uid,
    senderName: myName,
    createdAt: serverTimestamp(),
    reactions: {},
  });

  return {
    savedEntry: { id: newEntryReference.id, linkedMessageId: linkedMessageReference.id },
    saved: batch.commit(),
  };
}

/**
 * My last few dozen entries across all months — used to offer one-tap repeats
 * ("Auto ₹60") even on the 1st of the month when this month's list is empty.
 * Filtering to "mine" happens in the app to avoid needing a composite index.
 */
export function watchRecentEntries(familyCode, onChange, onError) {
  const recentQuery = query(entriesCollection(familyCode), orderBy("createdAt", "desc"), limit(80));
  return onSnapshot(
    recentQuery,
    (snapshot) => onChange(snapshot.docs.map((entrySnapshot) => ({ id: entrySnapshot.id, ...entrySnapshot.data({ serverTimestamps: "estimate" }) }))),
    onError,
  );
}

/** Sets (or clears, if it's the same emoji again) my reaction on a chat message. */
export async function toggleReaction(familyCode, currentUser, message, emoji) {
  const myCurrentReaction = message.reactions?.[currentUser.uid];
  await updateDoc(doc(messagesCollection(familyCode), message.id), {
    [`reactions.${currentUser.uid}`]: myCurrentReaction === emoji ? deleteField() : emoji,
  });
}

/** Deletes an entry and its chat notice together, so the chat doesn't mention a ghost entry. */
export async function deleteEntry(familyCode, entry) {
  const batch = writeBatch(database);
  batch.delete(doc(entriesCollection(familyCode), entry.id));
  if (entry.linkedMessageId) {
    batch.delete(doc(messagesCollection(familyCode), entry.linkedMessageId));
  }
  await batch.commit();
}

export async function sendChatMessage(familyCode, currentUser, myName, messageText) {
  const newMessageReference = doc(messagesCollection(familyCode));
  await setDoc(newMessageReference, {
    kind: "text",
    text: messageText,
    senderId: currentUser.uid,
    senderName: myName,
    createdAt: serverTimestamp(),
  });
}

export async function updateMonthlyBudget(familyCode, budgetAmount) {
  await updateDoc(familyDocument(familyCode), { monthlyBudget: budgetAmount });
}

export async function updateMyName(familyCode, currentUser, newName) {
  await updateDoc(familyDocument(familyCode), { [`members.${currentUser.uid}`]: newName });
}
