// Shared behaviour for every sheet (bottom sheets and the phone's full-screen ones).
//  - Pinned to the *visible* screen (visualViewport), so it always sits exactly above the iOS keyboard.
//  - Locks the page behind properly on iOS (body position: fixed), restored on close.
//  - Everything behind is `inert`: no focus, no screen reader, no keyboard ^ ∨ arrows into the page.
//  - Swipe down on the header / pill (or the sheet when it's scrolled to the top) follows the finger and closes.
//  - Phone Back closes it (a history entry is pushed on open), Esc closes it, focus returns where it was.
//
// Usage: const s = openSheet(back, { full, onClose }); ... s.close();
//   back  — the .ml-back element (holding one .ml-sheet); appended to <body> if it isn't in the page yet.
//   full  — full screen on phones (solid, no backdrop, no rounded top).
//   close() returns a Promise that resolves once the history entry is gone, so a caller that
//   navigates right after closing (pushState) should `await` it.

const stack = []; // open sheets, last = on top
let lockY = 0;
let ignorePops = 0;

const isPhone = () => window.matchMedia("(max-width: 640px)").matches;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function lockPage() {
  lockY = window.scrollY;
  const b = document.body.style;
  b.position = "fixed"; b.top = `-${lockY}px`; b.left = "0"; b.right = "0"; b.width = "100%";
  document.body.classList.add("ml-open");
}
function unlockPage() {
  const b = document.body.style;
  b.position = ""; b.top = ""; b.left = ""; b.right = ""; b.width = "";
  document.body.classList.remove("ml-open");
  window.scrollTo(0, lockY);
}

window.addEventListener("popstate", () => {
  if (ignorePops > 0) { ignorePops--; return; }
  const top = stack[stack.length - 1];
  if (top && top.hasEntry) { top.hasEntry = false; top.close(); }
});

/** The sheet on top, if any (used to keep global shortcuts out while one is open). */
export const topSheet = () => stack[stack.length - 1] || null;

export function openSheet(back, { full = false, onClose } = {}) {
  const sheet = back.querySelector(".ml-sheet") || back.firstElementChild;
  if (full) back.classList.add("sheet-full");
  if (!back.isConnected) document.body.appendChild(back);
  const prevFocus = document.activeElement;
  const me = { back, sheet, hasEntry: false, closed: false, close: null };

  // Back button closes the sheet. Pushed before the page is locked, so the entry we return to keeps the real scroll position.
  try { history.pushState({ ...(history.state || {}), sheet: true }, ""); me.hasEntry = true; } catch (e) { /* ignore */ }

  // Page behind: lock scrolling once (first sheet) and make it inert.
  if (!stack.length) lockPage();
  const madeInert = [];
  for (const el of document.body.children) {
    if (el === back || el.inert || el.tagName === "SCRIPT") continue;
    el.inert = true; madeInert.push(el);
  }
  stack.push(me);

  // Always fill exactly the visible screen (the area above the keyboard on phones).
  const vv = window.visualViewport;
  const fit = () => {
    if (!vv) return;
    const s = back.style;
    s.top = vv.offsetTop + "px"; s.left = vv.offsetLeft + "px";
    s.width = vv.width + "px"; s.height = vv.height + "px";
    s.right = "auto"; s.bottom = "auto";
  };
  if (vv) { vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); fit(); }

  const onKey = (e) => {
    if (e.key !== "Escape" || topSheet() !== me || e.defaultPrevented) return;
    e.preventDefault(); close();
  };
  back.addEventListener("keydown", onKey);
  back.addEventListener("click", (e) => { if (e.target === back) close(); });

  function close() {
    if (me.closed) return Promise.resolve();
    me.closed = true;
    if (vv) { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); }
    back.remove();
    const i = stack.indexOf(me); if (i >= 0) stack.splice(i, 1);
    madeInert.forEach((el) => { el.inert = false; });
    const last = !stack.length, y = lockY;
    if (last) unlockPage();
    if (prevFocus && prevFocus.focus && document.contains(prevFocus)) { try { prevFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    try { onClose && onClose(); } catch (e) { console.error(e); }
    // Closed by ✕ / swipe / Esc: take our history entry back off, so Back doesn't need an extra press.
    if (me.hasEntry) {
      me.hasEntry = false;
      return new Promise((resolve) => {
        ignorePops++;
        const done = () => {
          window.removeEventListener("popstate", done); clearTimeout(t);
          if (last && !stack.length && window.scrollY !== y) window.scrollTo(0, y); // some browsers restore 0 on the way back
          resolve();
        };
        const t = setTimeout(() => { if (ignorePops > 0) ignorePops--; done(); }, 400);
        window.addEventListener("popstate", done);
        history.back();
      });
    }
    return Promise.resolve();
  }
  me.close = close;

  addSwipe(me);

  // Move focus into the sheet unless the caller focuses something itself (it can do so right after).
  setTimeout(() => {
    if (me.closed || sheet.contains(document.activeElement)) return;
    const first = sheet.querySelector("[autofocus]") || (!isPhone() && sheet.querySelector(FOCUSABLE));
    if (first) first.focus({ preventScroll: true });
    else { if (!sheet.hasAttribute("tabindex")) sheet.setAttribute("tabindex", "-1"); sheet.focus({ preventScroll: true }); }
  }, 0);

  return me;
}

/** Drag down to close: follows the finger, closes past ~120px or on a quick flick, springs back otherwise. */
function addSwipe(me) {
  const { sheet } = me;
  let y0 = 0, t0 = 0, dy = 0, dragging = false, decided = false;
  const isHandle = (t) => t.closest && t.closest(".ml-grab, .sheet-head, .chat-head");
  const scroller = (t) => t.closest && t.closest(".sheet-body, .chat-thread, .kp-scroll");

  sheet.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    const t = e.target;
    if (t.closest && t.closest("input, textarea, select, [data-noswipe]")) return;
    if (!isHandle(t)) {
      // Elsewhere: only when nothing under the finger can still scroll up.
      const sc = scroller(t) || sheet;
      if (sc.scrollTop > 0 || sheet.scrollTop > 0) return;
      // The phone's full-screen sheets only drag from the header (their bodies are lists and forms).
      if (me.back.classList.contains("sheet-full") && isPhone()) return;
    }
    y0 = e.touches[0].clientY; t0 = Date.now(); dy = 0; dragging = true; decided = false;
  }, { passive: true });

  sheet.addEventListener("touchmove", (e) => {
    if (!dragging) return;
    const d = e.touches[0].clientY - y0;
    if (!decided) {
      if (Math.abs(d) < 6) return;
      decided = true;
      if (d < 0) { dragging = false; return; } // scrolling up: not a dismiss
      sheet.style.transition = "none";
    }
    dy = Math.max(0, d);
    sheet.style.transform = `translateY(${dy}px)`;
    if (e.cancelable) e.preventDefault();
  }, { passive: false });

  const end = () => {
    if (!dragging) return;
    dragging = false;
    if (!decided) return;
    const v = dy / Math.max(1, Date.now() - t0); // px per ms
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (dy > 120 || (dy > 30 && v > 0.6)) {
      sheet.style.transition = reduce ? "none" : "transform .16s ease-in";
      sheet.style.transform = "translateY(100%)";
      setTimeout(() => me.close(), reduce ? 0 : 150);
    } else {
      sheet.style.transition = reduce ? "none" : "transform .2s cubic-bezier(.2, .9, .3, 1.2)";
      sheet.style.transform = "";
      setTimeout(() => { sheet.style.transition = ""; }, 220);
    }
  };
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);
}
