const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
export function fitFrame(frame, w, h) {
  const width = clamp(frame.width, Math.min(320, w), w),
    height = clamp(frame.height, Math.min(240, h), h);
  return {
    width,
    height,
    left: clamp(frame.left, 0, w - width),
    top: clamp(frame.top, 0, h - height),
  };
}
export function modWindow(box, header, detach, presets = false) {
  const key = presets ? "hydractrl-presets-frame-v1" : "hydractrl-mod-frame-v1";
  let frame = {
      left: presets ? Math.max(8, innerWidth - 970) : innerWidth - 488,
      top: 48,
      width: 464,
      height: Math.min(presets ? 590 : 790, innerHeight - 80),
    },
    popup,
    watch,
    drag;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && Object.keys(frame).every((k) => Number.isFinite(saved[k]))) frame = saved;
  } catch {}
  function persist() {
    try {
      localStorage.setItem(key, JSON.stringify(frame));
    } catch {}
  }
  function place() {
    if (popup) return;
    frame = fitFrame(frame, innerWidth, innerHeight);
    for (const [k, v] of Object.entries(frame)) box.style[k] = v + "px";
  }
  function remember() {
    if (box.hidden || popup) return;
    frame = fitFrame(box.getBoundingClientRect(), innerWidth, innerHeight);
    place();
    persist();
  }
  const observer = new ResizeObserver(remember);
  observer.observe(box);
  window.addEventListener("resize", place);
  header.onpointerdown = (e) => {
    if (popup || e.button !== 0 || e.target.closest("button,select,input")) return;
    header.setPointerCapture(e.pointerId);
    drag = { x: e.clientX - frame.left, y: e.clientY - frame.top };
  };
  header.onpointermove = (e) => {
    if (!drag) return;
    frame.left = e.clientX - drag.x;
    frame.top = e.clientY - drag.y;
    place();
  };
  header.onlostpointercapture = () => {
    drag = null;
    persist();
  };
  box.addEventListener(
    "pointerdown",
    () => {
      if (popup) return;
      for (const el of document.querySelectorAll(".mod-panel,.bt-presets"))
        el.style.zIndex = el === box ? "1202" : "1201";
    },
    true,
  );
  function dock() {
    if (!popup) return;
    const child = popup;
    clearInterval(watch);
    popup = null;
    document.body.append(box);
    box.classList.remove("floating");
    detach.textContent = "Detach";
    place();
    persist();
    if (child.closed === false) child.close();
  }
  detach.onclick = () => {
    if (popup) {
      dock();
      return;
    }
    remember();
    const child = window.open(
      "",
      presets ? "Presets" : "Modulation",
      "width=" + Math.round(frame.width) + ",height=" + Math.round(frame.height) + ",resizable=yes",
    );
    if (!child) {
      box.querySelector("output").textContent = "Popup blocked";
      return;
    }
    popup = child;
    child.document.title = presets ? "HYDRACTRL · Presets" : "HYDRACTRL · MOD";
    child.document.body.style.cssText = "margin:0;background:#191d23";
    child.document.body.append(box);
    box.classList.add("floating");
    detach.textContent = "Dock";
    const size = () => {
      if (popup === child && child.innerWidth > 0 && child.innerHeight > 0) {
        frame.width = child.innerWidth;
        frame.height = child.innerHeight;
        persist();
      }
    };
    child.addEventListener("resize", size);
    const recover = () => {
      if (popup !== child) return;
      clearInterval(watch);
      popup = null;
      document.body.append(box);
      box.classList.remove("floating");
      detach.textContent = "Detach";
      place();
      persist();
    };
    child.addEventListener("beforeunload", recover, { once: true });
    child.addEventListener("pagehide", recover, { once: true });
    watch = setInterval(() => {
      if (child.closed) recover();
    }, 300);
  };
  window.addEventListener("pagehide", dock);
  place();
  return dock;
}
