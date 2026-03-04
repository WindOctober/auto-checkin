function textOf(el) {
  return (el && el.textContent ? el.textContent : "").replace(/\s+/g, " ").trim();
}

function isSignedText(text) {
  return /今日已签到|已签到/.test(text);
}

function isCheckinText(text) {
  return /签到/.test(text);
}

function findCheckinCard() {
  const cards = Array.from(document.querySelectorAll(".semi-card, .semi-card-body, [class*='card']"));
  for (const card of cards) {
    const t = textOf(card);
    if (/每日签到/.test(t)) {
      return card;
    }
  }
  return null;
}

function findCheckinButtonInScope(scope) {
  const buttons = Array.from(scope.querySelectorAll("button"));
  for (const btn of buttons) {
    const t = textOf(btn);
    if (isCheckinText(t) || isSignedText(t)) {
      return btn;
    }
  }

  return buttons.find((b) => b.disabled || b.getAttribute("aria-disabled") === "true") || null;
}

function findCheckinButtonFallback() {
  const allButtons = Array.from(document.querySelectorAll("button"));
  for (const btn of allButtons) {
    const t = textOf(btn);
    if (isCheckinText(t) || isSignedText(t)) {
      return btn;
    }
  }
  return null;
}

async function performDuckCodingCheckin() {
  const card = findCheckinCard();
  const cardTextBefore = card ? textOf(card) : "";
  if (isSignedText(cardTextBefore)) {
    return {
      status: "already_signed",
      detail: "Card shows already signed"
    };
  }

  const button = (card ? findCheckinButtonInScope(card) : null) || findCheckinButtonFallback();

  if (!button) {
    return {
      status: "not_found",
      detail: "Cannot find check-in button or card"
    };
  }

  const beforeText = textOf(button);
  const disabled = button.disabled || button.getAttribute("aria-disabled") === "true";

  if (disabled || isSignedText(beforeText)) {
    return {
      status: "already_signed",
      detail: beforeText || "already signed"
    };
  }

  button.click();
  await new Promise((r) => setTimeout(r, 1800));

  const afterText = textOf(button);
  const disabledAfter = button.disabled || button.getAttribute("aria-disabled") === "true";
  const cardTextAfter = card ? textOf(card) : "";

  if (disabledAfter || isSignedText(afterText) || isSignedText(cardTextAfter)) {
    return {
      status: "checked_in",
      detail: afterText || cardTextAfter || "clicked and now signed"
    };
  }

  return {
    status: "clicked_unknown",
    detail: afterText || "button clicked but state unclear"
  };
}

browser.runtime.onMessage.addListener((message) => {
  if (!message) {
    return undefined;
  }

  if (message.action === "perform-duckcoding-checkin") {
    return performDuckCodingCheckin();
  }

  return undefined;
});
