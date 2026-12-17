const key = "docformat.offline.docformatInspectorWidth";

// Reserve 420 px for the document and 12 px for the divider. A temporary
// window resize must not overwrite the user's preferred width.
export function inspectorSize(viewport, preferred) {
  const min = 300;
  const max = Math.max(min, Math.min(680, viewport - 432));
  const automatic = Math.max(365, Math.min(440, viewport * .31));
  const value = Number.isFinite(preferred) ? preferred : automatic;
  return { min, max, width: Math.max(min, Math.min(max, Math.round(value))) };
}

export function mountInspectorResize(handle, notify) {
  let preferred = null;
  try { preferred = JSON.parse(localStorage.getItem(key)); } catch { /* Use automatic width. */ }
  let drag = null;
  let size;

  function render(value = preferred) {
    size = inspectorSize(window.innerWidth, value);
    document.body.style.setProperty("--panel-width", size.width + "px");
    handle.setAttribute("aria-valuemin", size.min);
    handle.setAttribute("aria-valuemax", size.max);
    handle.setAttribute("aria-valuenow", size.width);
    handle.setAttribute("aria-valuetext", size.width + " pixel");
  }

  function save(value) {
    render(value);
    preferred = value === null ? null : size.width;
    try { localStorage.setItem(key, JSON.stringify(preferred)); }
    catch { notify("Không lưu được chiều rộng bảng kiểm tra cho lần sau.", "err"); }
  }

  function finish(commit) {
    if (!drag) return;
    const { id, width } = drag;
    drag = null;
    document.body.classList.remove("resizing-inspector");
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    if (commit && size.width !== width) save(size.width);
    else render();
  }

  handle.onpointerdown = event => {
    if (drag || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, width: size.width };
    document.body.classList.add("resizing-inspector");
  };
  handle.onpointermove = event => {
    if (drag?.id === event.pointerId) render(drag.width + drag.x - event.clientX);
  };
  handle.onpointerup = event => {
    if (drag?.id === event.pointerId) finish(true);
  };
  handle.onpointercancel = handle.onlostpointercapture = event => {
    if (drag?.id === event.pointerId) finish(false);
  };
  handle.ondblclick = () => save(null);
  handle.onkeydown = event => {
    if (drag || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? 40 : 10;
    const actions = {
      ArrowLeft: size.width + step, ArrowRight: size.width - step,
      Home: size.min, End: size.max, Enter: null
    };
    if (!Object.hasOwn(actions, event.key)) return;
    event.preventDefault();
    save(actions[event.key]);
  };
  window.addEventListener("keydown", event => {
    if (drag && event.key === "Escape") finish(false);
  });
  window.addEventListener("blur", () => finish(false));
  window.addEventListener("resize", () => {
    if (drag) finish(false);
    else render();
  });
  render();
}
