// Chat tab: a simple family group chat.
// Expense entries also appear here as cards. Tapping a card lets anyone react
// (👍 ❤️ 😮 🤔) — a one-tap way for Mom to say "ok" or "what's this?".

import { createElement, clearElement, showToast, friendlyErrorMessage } from "../dom.js";
import { sendChatMessage, toggleReaction } from "../data.js";
import { tapFeedback } from "../haptics.js";
import { findCategory } from "../categories.js";
import { formatRupees, formatClockTime, timestampToDate, toDateKey, dateKeyToFriendlyLabel } from "../format.js";

const CHAT_READ_UNTIL_KEY = "familyLedger.chatReadUntil";
const MAXIMUM_MESSAGE_LENGTH = 2000;
const NEAR_BOTTOM_THRESHOLD_PIXELS = 120;
const REACTION_CHOICES = ["👍", "❤️", "😮", "🤔"];

// Kept between refreshes so live updates only redraw the list, not the text box.
let messageListElement = null;
// Which entry card has its reaction picker open (only one at a time).
let messageIdWithOpenPicker = null;
let lastRenderedMessageId = null;

export function renderChatTab(panelElement, appState, appActions) {
  const messageInput = createElement("textarea", {
    className: "message-input",
    attributes: { rows: 1, placeholder: "Message", maxlength: MAXIMUM_MESSAGE_LENGTH, autocapitalize: "sentences" },
  });
  const sendButton = createElement("button", { className: "send-button", attributes: { "aria-label": "Send" }, text: "➤" });

  // Grow the text box with the message (up to a few lines) instead of scrolling inside a tiny box.
  messageInput.addEventListener("input", () => {
    messageInput.style.height = "auto";
    messageInput.style.height = `${Math.min(messageInput.scrollHeight, 120)}px`;
  });

  async function sendTypedMessage() {
    const messageText = messageInput.value.trim();
    if (!messageText) return;
    // Clear immediately so it feels instant; put the text back if sending fails.
    messageInput.value = "";
    messageInput.style.height = "auto";
    messageInput.focus();
    try {
      await sendChatMessage(appState.familyCode, appState.currentUser, appState.myName, messageText);
    } catch (sendError) {
      messageInput.value = messageText;
      showToast(friendlyErrorMessage(sendError), "error");
    }
  }

  sendButton.addEventListener("click", sendTypedMessage);

  messageListElement = createElement("div", { className: "message-list" });

  panelElement.append(
    createElement("header", { className: "top-bar chat-top-bar" }, [
      createElement("div", {}, [
        createElement("h1", { className: "month-name", text: "Chat" }),
        createElement("p", { className: "chat-members", text: describeMembers(appState) }),
      ]),
      createElement("button", {
        className: "avatar avatar-button",
        text: (appState.myName || "?").trim().charAt(0).toUpperCase(),
        attributes: { "aria-label": "Family settings" },
        onClick: appActions.openFamily,
      }),
    ]),
    messageListElement,
    createElement("div", { className: "composer" }, [messageInput, sendButton]),
  );

  refreshChatMessages(appState, { forceScrollToBottom: true });
}

function describeMembers(appState) {
  const memberNames = Object.values(appState.family?.members || {});
  return memberNames.join(" · ");
}

export function refreshChatMessages(appState, { forceScrollToBottom = false } = {}) {
  if (!messageListElement || !messageListElement.isConnected) return;

  // Only auto-scroll if the reader was already at the bottom, otherwise
  // a new message would yank them away from something older they were reading.
  const distanceFromBottom = messageListElement.scrollHeight - messageListElement.scrollTop - messageListElement.clientHeight;
  const wasNearBottom = distanceFromBottom < NEAR_BOTTOM_THRESHOLD_PIXELS;
  const lastMessage = appState.messages[appState.messages.length - 1];
  // "I just sent something" = there's a new last message and it's mine.
  const iJustSentSomething = lastMessage?.id !== lastRenderedMessageId && lastMessage?.senderId === appState.currentUser.uid;
  lastRenderedMessageId = lastMessage?.id;
  const previousScrollTop = messageListElement.scrollTop;

  clearElement(messageListElement);

  if (appState.messages.length === 0) {
    messageListElement.append(
      createElement("div", { className: "empty-state" }, [
        createElement("p", { className: "empty-emoji", text: "👋" }),
        createElement("p", { text: "Say hello!" }),
      ]),
    );
    return;
  }

  let previousDayKey = null;
  for (const message of appState.messages) {
    const sentAt = timestampToDate(message.createdAt);
    const dayKey = toDateKey(sentAt);
    // A small date divider whenever the day changes, like WhatsApp.
    if (dayKey !== previousDayKey) {
      messageListElement.append(createElement("div", { className: "day-divider" }, [createElement("span", { text: dateKeyToFriendlyLabel(dayKey) })]));
      previousDayKey = dayKey;
    }
    messageListElement.append(message.kind === "entry" ? renderEntryNotice(message, sentAt, appState) : renderTextBubble(message, sentAt, appState));
  }

  if (forceScrollToBottom || wasNearBottom || iJustSentSomething) {
    messageListElement.scrollTop = messageListElement.scrollHeight;
  } else {
    messageListElement.scrollTop = previousScrollTop; // stay where the reader was
  }
}

function renderTextBubble(message, sentAt, appState) {
  const isMine = message.senderId === appState.currentUser.uid;
  return createElement("div", { className: `message-row ${isMine ? "is-mine" : "is-theirs"}` }, [
    createElement("div", { className: "message-bubble" }, [
      isMine ? null : createElement("span", { className: "sender-name", text: message.senderName }),
      createElement("span", { className: "message-text", text: message.text }),
      createElement("span", { className: "message-time", text: formatClockTime(sentAt) }),
    ]),
  ]);
}

function renderEntryNotice(message, sentAt, appState) {
  const category = findCategory(message.category);
  const isMine = message.senderId === appState.currentUser.uid;
  const who = isMine ? "You" : message.senderName;
  const verb = message.entryType === "received" ? "received" : "spent";
  const isPickerOpen = messageIdWithOpenPicker === message.id;
  const reactions = message.reactions || {};
  const myReaction = reactions[appState.currentUser.uid];

  // Count each emoji: { "👍": 2, "🤔": 1 }
  const reactionCounts = new Map();
  for (const emoji of Object.values(reactions)) reactionCounts.set(emoji, (reactionCounts.get(emoji) || 0) + 1);

  const card = createElement(
    "button",
    {
      className: `entry-card ${isMine ? "is-mine" : ""}`,
      style: `--category-color: ${category.color}`,
      onClick: () => {
        tapFeedback();
        messageIdWithOpenPicker = isPickerOpen ? null : message.id;
        refreshChatMessages(appState);
      },
    },
    [
      createElement("span", { className: "entry-card-emoji", text: category.emoji }),
      createElement("span", { className: "entry-card-body" }, [
        createElement("span", { className: "entry-card-amount", text: `${message.entryType === "received" ? "+" : ""}${formatRupees(message.amount)}` }),
        createElement("span", { className: "entry-card-detail", text: `${who} ${verb}${message.entryType === "received" ? "" : ` · ${category.label}`}` }),
        message.text ? createElement("span", { className: "entry-card-note", text: message.text }) : null,
      ]),
      createElement("span", { className: "message-time", text: formatClockTime(sentAt) }),
    ],
  );

  const reactionSummary = reactionCounts.size
    ? createElement(
        "div",
        { className: "reaction-summary" },
        [...reactionCounts.entries()].map(([emoji, count]) =>
          createElement("span", { className: `reaction-count ${myReaction === emoji ? "is-mine" : ""}`, text: count > 1 ? `${emoji} ${count}` : emoji }),
        ),
      )
    : null;

  const picker = isPickerOpen
    ? createElement(
        "div",
        { className: "reaction-picker" },
        REACTION_CHOICES.map((emoji) =>
          createElement("button", {
            className: `reaction-choice ${myReaction === emoji ? "is-selected" : ""}`,
            text: emoji,
            onClick: () => {
              tapFeedback();
              messageIdWithOpenPicker = null;
              toggleReaction(appState.familyCode, appState.currentUser, message, emoji).catch((reactionError) => showToast(friendlyErrorMessage(reactionError), "error"));
              refreshChatMessages(appState);
            },
          }),
        ),
      )
    : null;

  return createElement("div", { className: `entry-card-wrap ${isMine ? "is-mine" : "is-theirs"}` }, [card, reactionSummary, picker]);
}

// ---------- Unread count ----------

function readUntilTimestamp(appState) {
  return Number(localStorage.getItem(`${CHAT_READ_UNTIL_KEY}.${appState.familyCode}`)) || 0;
}

export function countUnreadMessages(appState) {
  const readUntil = readUntilTimestamp(appState);
  return appState.messages.filter((message) => message.senderId !== appState.currentUser.uid && timestampToDate(message.createdAt).getTime() > readUntil).length;
}

export function markChatAsRead(appState) {
  const newestMessage = appState.messages[appState.messages.length - 1];
  if (!newestMessage) return;
  localStorage.setItem(`${CHAT_READ_UNTIL_KEY}.${appState.familyCode}`, String(timestampToDate(newestMessage.createdAt).getTime()));
}
