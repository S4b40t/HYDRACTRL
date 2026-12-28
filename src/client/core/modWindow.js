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
export function modWindow(box, header, detach) {
  const key = "hydractrl-mod-frame-v1";
  let frame = {
      left: innerWidth - 488,
      top: 48,
      width: 464,
      height: Math.min(790, innerHeight - 80),
    },
    popup,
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
  function dock() {
    if (!popup) return;
    const child = popup;
    popup = null;
    document.body.append(box);
    box.classList.remove("floating");
    detach.textContent = "Detach";
    place();
    persist();
    if (!child.closed) child.close();
  }
  detach.onclick = () => {
    if (popup) {
      dock();
      return;
    }
    remember();
    const child = window.open(
      "",
      "Modulation",
      "width=" + Math.round(frame.width) + ",height=" + Math.round(frame.height) + ",resizable=yes",
    );
    if (!child) {
      box.querySelector("output").textContent = "Popup blocked";
      return;
    }
    popup = child;
    child.document.title = "HYDRACTRL · MOD";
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
    child.addEventListener("beforeunload", () => {
      if (popup === child) {
        popup = null;
        document.body.append(box);
        box.classList.remove("floating");
        detach.textContent = "Detach";
        place();
        persist();
      }
    });
  };
  window.addEventListener("pagehide", dock);
  place();
  return dock;
}
