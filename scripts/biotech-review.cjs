// Launch with the repository Electron binary from the repository root after build.
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const demo = process.argv.includes("--demo");
const root = path.resolve("public");
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "biotech-review-")));
const fixture = fs.readFileSync("docs/Specimen-01.json", "utf8");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
app
  .whenReady()
  .then(async () => {
    session.defaultSession.setPermissionRequestHandler((_, __, reply) => reply(false));
    session.defaultSession.protocol.handle("http", (request) => {
      const url = new URL(request.url);
      if (url.pathname === "/blank")
        return new Response("<html></html>", { headers: { "Content-Type": "text/html" } });
      const file = path.resolve(root, "." + (url.pathname === "/app" ? "/app.html" : url.pathname));
      if (
        !file.startsWith(root + path.sep) ||
        !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
      )
        return new Response("", { status: 404 });
      return new Response(fs.readFileSync(file), {
        headers: {
          "Content-Type":
            {
              ".html": "text/html",
              ".css": "text/css",
              ".js": "application/javascript",
              ".json": "application/json",
            }[path.extname(file)] || "application/octet-stream",
        },
      });
    });
    async function launch() {
      const win = new BrowserWindow({
        show: demo,
        width: 1280,
        height: 720,
        webPreferences: { backgroundThrottling: false },
      });
      win.webContents.on("console-message", (d) => {
        if (d.level === "error") console.log("renderer", d.message.slice(0, 220));
      });
      win.webContents.on("did-fail-load", () => console.error("load failure"));
      const run = (code) => win.webContents.executeJavaScript(code, true);
      await win.loadURL("http://127.0.0.1:43129/blank");
      await run('localStorage.setItem("hydractrl-collection-v2",' + JSON.stringify(fixture) + ")");
      await win.loadURL("http://127.0.0.1:43129/app");
      for (let i = 0; i < 80 && !(await run("Boolean(window.slotsPanel&&window.hydractrl)")); i++)
        await sleep(100);
      if (!(await run("Boolean(window.slotsPanel&&window.hydractrl)")))
        throw Error("Editor startup");
      run.reload = () => win.loadURL("http://127.0.0.1:43129/app");
      return run;
    }
    if (demo) {
      const run = await launch();
      await run("window.hideInfoPanel?.();slotsPanel.loadSlot(0,true,0)");
      await run('document.querySelector(".editor-tabs button:last-child").click();true');
      return;
    }
    const a = await launch(),
      b = await launch();
    for (const [i, run] of [a, b].entries()) {
      await run("mainHydra.synth.setResolution(320,180);true");
      const ok = await run("slotsPanel.loadSlot(" + i + ",true,0)");
      console.log("Scene", i, ok);
      if (!ok) throw Error("Recall");
    }
    const pixels =
      "mainHydra.o.flatMap(o=>o.fbos.map(framebuffer=>Array.from(o.regl.read({framebuffer,width:1,height:1}))))";
    await sleep(3500);
    for (const run of [a, b]) {
      const visible = await run(
        "mainHydra.o[0].fbos.map(framebuffer=>mainHydra.o[0].regl.read({framebuffer}).some((v,i)=>i%4!==3&&v>5))",
      );
      if (!visible.every(Boolean)) throw Error("No visible RGB");
      console.log(
        "Alpha",
        await run(
          "mainHydra.o[0].fbos.map(framebuffer=>mainHydra.o[0].regl.read({framebuffer,width:1,height:1})[3])",
        ),
      );
      console.log(
        "Visible",
        visible,
        await run(
          '[mainHydra.synth.time,mainHydra.synth.stats.fps,document.visibilityState,mainHydra.o[0].draw.toString().slice(0,40),document.querySelector(".error-notification")?.innerText]',
        ),
      );
    }
    await b(
      "mainHydra.o.forEach(o=>{o.realTick=o.tick;o.tick=()=>{};o.fbos.forEach((framebuffer,i)=>o.regl.clear({framebuffer,color:[i,1,0,1]}))});true",
    );
    const cleared = await a(`(async()=>{
 const h=mainHydra
 h.o.forEach(o=>o.fbos.forEach((framebuffer,i)=>o.regl.clear({framebuffer,color:[1,0,i,1]})))
 const clear=h.o[0].regl.clear
 let n=0,result
 h.o[0].regl.clear=options=>{clear(options);if(options.framebuffer&&++n===8)result=${pixels}}
 try{await slotsPanel.loadSlot(0,true,0)}finally{h.o[0].regl.clear=clear}
 return result
 })()`);
    const untouched = await b(pixels);
    if (
      untouched.some(
        ([r, g, blue, alpha], i) => r !== 255 * (i % 2) || g !== 255 || blue !== 0 || alpha !== 255,
      )
    )
      throw Error("B changed");
    await b("mainHydra.o.forEach(o=>{o.tick=o.realTick});true");
    console.log("B1", cleared, "other renderer unchanged");
    if (cleared?.length !== 8 || cleared.flat().some(Boolean)) throw Error("B1 failed");
    await a(
      `window.reviewRuns=0;hydractrl.events.on("sketch:run",()=>window.reviewRuns++);window.moveToNextSlotOnSave=true;document.querySelector(".editor-tabs button:last-child").click();true`,
    );
    const found = await a(`(()=>{
 window.dispatchEvent(new KeyboardEvent('keydown',{key:'f',ctrlKey:true,shiftKey:true}))
 const panel=document.querySelector('.metadata-panel')
 const input=panel.querySelector('input[placeholder^="Keys"]')
 input.value='Halo';input.dispatchEvent(new Event('input'))
 const list=panel.querySelector('[title=Matches]')
 list.selectedIndex=1;list.dispatchEvent(new Event('change'))
 const hit=panel.querySelector('select').value
 const follow=panel.querySelector('input[type=checkbox]');follow.click()
 return hit
})()`);
    if (found !== "study-1") throw Error("Inactive search failed " + found);
    const text = await a('document.querySelector(".metadata-panel .cm-content").innerText');
    console.log("Source", text);
    if (!text.includes("0.65")) throw Error("Wrong document");
    await a(
      `const el=document.querySelector('.metadata-panel .cm-content');const view=el.cmView.rootView.view;view.dispatch({changes:{from:0,to:view.state.doc.length,insert:'{"zoom":1.8,"damping":0.32}'}});true`,
    );
    await sleep(120);
    console.log(
      "Draft",
      await a(
        '[document.activeElement.className,document.querySelector(".metadata-panel .cm-content").innerText,document.querySelector(".metadata-panel output").textContent]',
      ),
    );
    await a(
      `for(const key of ['Enter','s'])window.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:true}));document.getElementById('run-btn').click();document.getElementById('save-btn').click();true`,
    );
    await sleep(150);
    const saved = await a(
      `[JSON.parse(localStorage.getItem("hydractrl-collection-v2")).banks[0].metadata.biotech.instruments.iris.damping,reviewRuns,slotsPanel.getActiveSlotIndex()]`,
    );
    console.log("C1 saved,runs,index", saved);
    if (saved.join() !== "0.32,0,0") throw Error("C1 failed");
    await a(
      `Array.from(document.querySelectorAll('.metadata-panel button')).find(b=>b.textContent==='Apply').click();true`,
    );
    await sleep(200);
    const status = await a("document.querySelector('.metadata-panel output').textContent");
    console.log("M4", status);
    if (!status.startsWith("Applied")) throw Error(status);
    await a(
      `(()=>{const v=document.querySelector('.metadata-panel .cm-content').cmView.rootView.view;v.dispatch({changes:{from:0,to:v.state.doc.length,insert:'{"damping":1,"damping":2}'}});document.getElementById('save-btn').click()})()`,
    );
    const failed = await a("document.querySelector('.metadata-panel output').textContent");
    if (!failed.includes("Duplicate")) throw Error("C2 failed: " + failed);
    await a('document.querySelector("[data-tab=main]").click();true');
    const recovered = await a(
      'document.querySelector(".editor-tabs button:last-child").click();document.querySelector(".metadata-panel output").textContent',
    );
    if (!recovered.includes("Recovered")) throw Error("C2 recovery");
    console.log("C2", failed, recovered);
    if (process.argv[2]) {
      const data = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
      const setup = JSON.parse(data["hydractrl-setup-v1"]).lastA;
      const scenes = [0, 8, 15].map((i) => data["hydractrl-slot-bank-0-slot-" + i]);
      if (!scenes.every((v, i) => v.includes(["Pulse Web", "Drunk Bee", "Mischief Trio"][i])))
        throw Error("Wrong B2 source");
      await a("window.reviewFixture=" + JSON.stringify({ setup, scenes }) + ";true");
      await a(
        'document.querySelector("[data-tab=main]").click();window.reviewSource=0;window._editorProxy._editor.getAllCode=()=>({setup:reviewFixture.setup,main:reviewFixture.scenes[reviewSource%3]});true',
      );
      for (let i = 0; i < 100; i++) {
        const before = await a("reviewRuns");
        await a("reviewSource=" + i + ';document.querySelector("#run-btn").click();true');
        for (let j = 0; j < 100 && (await a("reviewRuns")) === before; j++) await sleep(60);
        if ((await a("reviewRuns")) !== before + 1)
          throw Error(
            "Run failed " +
              i +
              " " +
              (await a('document.querySelector(".error-notification")?.innerText')),
          );
        if (i % 10 === 9)
          console.log(
            "B2",
            i + 1,
            await a(
              "[performance.memory.usedJSHeapSize,mainHydra.regl.stats.framebufferCount,mainHydra.regl.stats.textureCount,mainHydra.regl.stats.shaderCount]",
            ),
          );
      }
    }
    await a.reload();
    for (let i = 0; i < 100 && !(await a("Boolean(window.hydractrl&&window.slotsPanel)")); i++)
      await sleep(100);
    const reopened = await a(
      `(async()=>{await slotsPanel.loadSlot(0,true,0);document.querySelector(".editor-tabs button:last-child").click();return [document.querySelector(".metadata-panel output").textContent,JSON.parse(localStorage.getItem("hydractrl-collection-v2")).banks[0].metadata.biotech.instruments.iris.damping]})()`,
    );
    if (!reopened[0].includes("Recovered") || reopened[1] !== 0.32)
      throw Error("Restart recovery failed");
    console.log("C2 renderer restart", reopened);
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
