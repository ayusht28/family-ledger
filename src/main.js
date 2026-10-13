// App entry point: decides which screen to show and keeps it in sync with Firestore.
//
// Flow:
//   1. No Firebase config baked in   → "setup needed" screen (developer mistake, not Mom's)
//   2. Not part of a family yet      → onboarding: create a family or join with a code
//   3. Part of a family              → main app with two tabs: Home and Chat.
//      Family settings (code, budget, name) open as a sheet from the avatar button.

import "./styles.css";
import { App as CapacitorApp } from "@capacitor/app";
import { isFirebaseConfigured, waitForSignedInUser } from "./firebase.js";
import { cleanFamilyCode, createFamily, joinFamily, isStillMember, watchFamily, watchEntriesForMonth, watchMessages, watchRecentEntries } from "./data.js";
import { createElement, clearElement, showToast, friendlyErrorMessage } from "./dom.js";
import { toMonthKey } from "./format.js";
import { renderHomeTab } from "./screens/home.js";
import { renderChatTab, refreshChatMessages, countUnreadMessages, markChatAsRead } from "./screens/chat.js";
import { openFamilySheet, refreshFamilySheet } from "./screens/family-sheet.js";
import { closeTopmostOverlay } from "./screens/overlays.js";

// localStorage keys. Only the family code and display name are stored on the phone;
// all real data lives in Firestore.
const SAVED_FAMILY_CODE_KEY = "familyLedger.familyCode";
const SAVED_DISPLAY_NAME_KEY = "familyLedger.displayName";

const appRoot = document.getElementById("app");

// One shared state object. Screens read from it and call `refreshActiveTab()` after changes.
const appState = {
  currentUser: null,
  familyCode: localStorage.getItem(SAVED_FAMILY_CODE_KEY),
  myName: localStorage.getItem(SAVED_DISPLAY_NAME_KEY) || "",
  family: null,
  entries: [],
  messages: [],
  recentEntries: [],
  viewedMonthKey: toMonthKey(new Date()),
  activeTab: "home",
  liveListenerStoppers: [],
  monthListenerStopper: null,
};

// ---------- Startup ----------

async function startApp() {
  if (!isFirebaseConfigured) {
    renderConfigurationMissingScreen();
    return;
  }

  renderLoadingScreen();

  try {
    appState.currentUser = await waitForSignedInUser();
  } catch (signInError) {
    renderFatalErrorScreen(friendlyErrorMessage(signInError));
    return;
  }

  // A saved code from an old install may no longer match this phone's ID.
  if (appState.familyCode && !(await isStillMember(appState.currentUser, appState.familyCode))) {
    forgetFamilyOnThisPhone();
  }

  if (appState.familyCode) {
    enterMainApp();
  } else {
    renderOnboardingScreen();
  }

  registerAndroidBackButton();
}

// ---------- Simple full-screen states ----------

function renderLoadingScreen() {
  clearElement(appRoot);
  appRoot.append(
    createElement("div", { className: "centered-screen" }, [
      createElement("div", { className: "brand-mark", text: "₹" }),
      createElement("p", { className: "muted-text", text: "Opening Family Ledger…" }),
    ]),
  );
}

function renderConfigurationMissingScreen() {
  clearElement(appRoot);
  appRoot.append(
    createElement("div", { className: "centered-screen" }, [
      createElement("div", { className: "brand-mark", text: "!" }),
      createElement("h1", { className: "screen-title", text: "Setup needed" }),
      createElement("p", {
        className: "muted-text",
        text: "This copy of the app was built without Firebase settings. Add them to .env (or GitHub secrets) and build again. See SETUP.md.",
      }),
    ]),
  );
}

function renderFatalErrorScreen(message) {
  clearElement(appRoot);
  appRoot.append(
    createElement("div", { className: "centered-screen" }, [
      createElement("div", { className: "brand-mark", text: "!" }),
      createElement("h1", { className: "screen-title", text: "Couldn't start" }),
      createElement("p", { className: "muted-text", text: message }),
      createElement("button", { className: "primary-button", text: "Try again", onClick: startApp }),
    ]),
  );
}

// ---------- Onboarding: create or join a family ----------

function renderOnboardingScreen() {
  clearElement(appRoot);

  const nameInput = createElement("input", {
    className: "text-field",
    value: appState.myName,
    attributes: { placeholder: "Your name", maxlength: 30, autocomplete: "off", autocapitalize: "words" },
  });
  const codeInput = createElement("input", {
    className: "text-field code-field",
    attributes: { placeholder: "8-letter code", maxlength: 12, autocomplete: "off", autocapitalize: "characters" },
  });

  const createButton = createElement("button", { className: "primary-button", text: "Start a family" });
  const joinButton = createElement("button", { className: "secondary-button", text: "Join" });

  // Both actions need a name first, so check it in one place.
  function readNameOrComplain() {
    const typedName = nameInput.value.trim();
    if (!typedName) {
      showToast("Please type your name first.");
      nameInput.focus();
      return null;
    }
    return typedName;
  }

  async function runWhileButtonBusy(button, busyLabel, action) {
    const originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = busyLabel;
    try {
      await action();
    } catch (actionError) {
      showToast(friendlyErrorMessage(actionError), "error");
      button.disabled = false;
      button.textContent = originalLabel;
    }
  }

  createButton.addEventListener("click", () => {
    const typedName = readNameOrComplain();
    if (!typedName) return;
    runWhileButtonBusy(createButton, "Creating…", async () => {
      const newFamilyCode = await createFamily(appState.currentUser, typedName);
      rememberFamilyOnThisPhone(newFamilyCode, typedName);
      appState.activeTab = "home";
      enterMainApp();
      // Open the family sheet straight away: the next thing to do is share the code.
      openFamilySheet(appState, appActions);
    });
  });

  joinButton.addEventListener("click", () => {
    const typedName = readNameOrComplain();
    if (!typedName) return;
    const typedCode = cleanFamilyCode(codeInput.value);
    if (typedCode.length < 6) {
      showToast("Type the family code from the other phone.");
      codeInput.focus();
      return;
    }
    runWhileButtonBusy(joinButton, "Joining…", async () => {
      await joinFamily(appState.currentUser, typedCode, typedName);
      rememberFamilyOnThisPhone(typedCode, typedName);
      appState.activeTab = "home";
      enterMainApp();
      showToast(`Welcome, ${typedName}!`, "success");
    });
  });

  // The join row stays hidden until asked for: one obvious button, one quiet link.
  const joinRow = createElement("div", { className: "inline-row", attributes: { hidden: true } }, [codeInput, joinButton]);
  const haveCodeLink = createElement("button", {
    className: "text-button",
    text: "I have a family code",
    onClick: () => {
      joinRow.hidden = false;
      haveCodeLink.hidden = true;
      codeInput.focus();
    },
  });

  appRoot.append(
    createElement("div", { className: "onboarding-screen" }, [
      createElement("div", { className: "onboarding-hero" }, [
        createElement("div", { className: "brand-mark", text: "₹" }),
        createElement("h1", { className: "screen-title", text: "Family\nLedger" }),
        createElement("p", { className: "muted-text", text: "Spend. Share. Stay in touch." }),
      ]),
      createElement("div", { className: "onboarding-actions" }, [
        nameInput,
        createButton,
        haveCodeLink,
        joinRow,
      ]),
    ]),
  );
}

function rememberFamilyOnThisPhone(familyCode, displayName) {
  appState.familyCode = familyCode;
  appState.myName = displayName;
  localStorage.setItem(SAVED_FAMILY_CODE_KEY, familyCode);
  localStorage.setItem(SAVED_DISPLAY_NAME_KEY, displayName);
}

function forgetFamilyOnThisPhone() {
  stopAllLiveListeners();
  appState.familyCode = null;
  appState.family = null;
  appState.entries = [];
  appState.messages = [];
  localStorage.removeItem(SAVED_FAMILY_CODE_KEY);
}

// ---------- Main app shell ----------

const tabDefinitions = [
  { id: "home", label: "Home" },
  { id: "chat", label: "Chat" },
];

let tabPanelElement = null;
const tabButtonsById = new Map();

function enterMainApp() {
  clearElement(appRoot);
  tabButtonsById.clear();

  tabPanelElement = createElement("main", { className: "tab-panel" });

  const bottomNavigation = createElement(
    "nav",
    { className: "bottom-navigation" },
    tabDefinitions.map((tab) => {
      const unreadBadge = createElement("span", { className: "unread-badge", attributes: { hidden: true } });
      const tabButton = createElement(
        "button",
        { className: "nav-button", onClick: () => switchToTab(tab.id) },
        [createElement("span", { text: tab.label }), unreadBadge],
      );
      tabButton.unreadBadge = unreadBadge;
      tabButtonsById.set(tab.id, tabButton);
      return tabButton;
    }),
  );

  appRoot.append(createElement("div", { className: "app-shell" }, [tabPanelElement, bottomNavigation]));

  startLiveListeners();
  switchToTab(appState.activeTab);
}

function switchToTab(tabId) {
  appState.activeTab = tabId;
  for (const [id, button] of tabButtonsById) {
    button.classList.toggle("is-active", id === tabId);
  }
  clearElement(tabPanelElement);
  tabPanelElement.dataset.tab = tabId;

  if (tabId === "home") renderHomeTab(tabPanelElement, appState, appActions);
  if (tabId === "chat") {
    renderChatTab(tabPanelElement, appState, appActions);
    markChatAsRead(appState);
  }

  updateUnreadBadge();
}

/** Called whenever live data changes. Only redraws what's on screen. */
function refreshActiveTab() {
  if (!tabPanelElement) return;

  if (appState.activeTab === "home") {
    renderHomeTab(tabPanelElement, appState, appActions);
  } else if (appState.activeTab === "chat") {
    // Only the message list — redrawing the whole tab would wipe a half-typed message.
    refreshChatMessages(appState);
    markChatAsRead(appState);
  }
  refreshFamilySheet(appState, appActions);
  updateUnreadBadge();
}

function updateUnreadBadge() {
  const chatButton = tabButtonsById.get("chat");
  if (!chatButton) return;
  const unreadCount = appState.activeTab === "chat" ? 0 : countUnreadMessages(appState);
  chatButton.unreadBadge.hidden = unreadCount === 0;
  chatButton.unreadBadge.textContent = unreadCount > 9 ? "9+" : String(unreadCount);
}

// ---------- Live data from Firestore ----------

function handleListenerError(listenerError) {
  // A permission error on a live listener means this phone is no longer in the family.
  if (listenerError.code === "permission-denied") {
    forgetFamilyOnThisPhone();
    renderOnboardingScreen();
    showToast("This phone isn't in that family any more. Join again with the code.", "error");
    return;
  }
  showToast(friendlyErrorMessage(listenerError), "error");
}

function startLiveListeners() {
  stopAllLiveListeners();
  const { familyCode } = appState;

  appState.liveListenerStoppers.push(
    watchFamily(
      familyCode,
      (familyData) => {
        appState.family = familyData;
        // Keep the locally saved name in step if it was changed on the Family tab.
        const nameOnServer = familyData?.members?.[appState.currentUser.uid];
        if (nameOnServer && nameOnServer !== appState.myName) {
          appState.myName = nameOnServer;
          localStorage.setItem(SAVED_DISPLAY_NAME_KEY, nameOnServer);
        }
        refreshActiveTab();
      },
      handleListenerError,
    ),
    watchMessages(
      familyCode,
      (messages) => {
        appState.messages = messages;
        refreshActiveTab();
      },
      handleListenerError,
    ),
    watchRecentEntries(
      familyCode,
      (recentEntries) => {
        appState.recentEntries = recentEntries;
        if (appState.activeTab === "home") refreshActiveTab();
      },
      handleListenerError,
    ),
  );

  watchViewedMonth();
}

/** The month listener is separate because it restarts every time the user flips months. */
function watchViewedMonth() {
  if (appState.monthListenerStopper) appState.monthListenerStopper();
  appState.entries = [];
  appState.isLoadingEntries = true;
  appState.monthListenerStopper = watchEntriesForMonth(
    appState.familyCode,
    appState.viewedMonthKey,
    (entries) => {
      appState.entries = entries;
      appState.isLoadingEntries = false;
      refreshActiveTab();
    },
    handleListenerError,
  );
}

function stopAllLiveListeners() {
  for (const stopListening of appState.liveListenerStoppers) stopListening();
  appState.liveListenerStoppers = [];
  if (appState.monthListenerStopper) appState.monthListenerStopper();
  appState.monthListenerStopper = null;
}

// Actions the screens can trigger without importing main.js (avoids circular imports).
const appActions = {
  showMonth(monthKey) {
    appState.viewedMonthKey = monthKey;
    watchViewedMonth();
    refreshActiveTab();
  },
  leaveFamilyOnThisPhone() {
    forgetFamilyOnThisPhone();
    appState.activeTab = "home";
    renderOnboardingScreen();
  },
  openFamily() {
    openFamilySheet(appState, appActions);
  },
  goToTab(tabId) {
    switchToTab(tabId);
  },
  refresh: refreshActiveTab,
};

// ---------- Android back button ----------

function registerAndroidBackButton() {
  // Without this, the hardware back button closes the whole app even when a form is open.
  CapacitorApp.addListener("backButton", () => {
    if (closeTopmostOverlay()) return;
    if (appState.familyCode && appState.activeTab !== "home") {
      switchToTab("home");
      return;
    }
    CapacitorApp.minimizeApp();
  }).catch(() => {
    // Running in a normal browser during development: there is no back button to handle.
  });
}

startApp();
