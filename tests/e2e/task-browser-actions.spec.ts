import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { type ElectronApplication, expect, type TestInfo, test } from "@playwright/test";
import type { CrewmateBrowser, TaskBrowsers } from "../../src/core/browser/taskBrowsers";
import { TASK_BROWSER_PAGE } from "../../src/shared/taskBrowser";
import { importMetaOf } from "../helpers/cjsBundle";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { closeSite, pageSays } from "./taskBrowser";

const SITE = `<!doctype html><title>Browser actions</title>
<style>body{font:20px sans-serif;padding:24px}button,input{font:inherit}#menu{display:none}#hover:hover+#menu{display:block}#source,#target{display:inline-block;padding:30px;border:2px solid;margin:20px}#pad{height:1800px}</style>
<h1>Browser actions</h1><button id="hover">Show menu</button><p id="menu">Menu opened</p>
<label>Name <input id="name"></label><label>City <input id="city"></label>
<button id="source">Drag item</button><button id="target">Drop here</button><p id="result">Not dropped</p>
<div id="pad"></div><button id="bottom">End of page</button>
<script>let down=false;source.onpointerdown=e=>{down=e.isTrusted};target.onpointerup=e=>{if(down&&e.isTrusted)result.textContent='Dropped with real input';down=false};if(location.search==='?native'){source.draggable=true;target.ondragover=e=>e.preventDefault();target.ondrop=e=>{e.preventDefault();if(e.isTrusted)result.textContent='Dropped with native drag'};}</script>`;

/**
 * A list that moves its item as drag libraries do: on the page's next frame,
 * forgetting a move no frame has drawn when the pointer lets go. It says how
 * many frames the page drew between the press and the release, and when the
 * browser has slowed the page to about a frame a second, as it slows a window
 * that is never shown on Linux and Windows. The browser counts only frames
 * that change the page towards that, so each one changes how a line looks.
 */
const slowList = (name: string, frame = "") => `<!doctype html><title>${name}</title>
<style>body{font:20px sans-serif;margin:12px}button{display:block;font:inherit;width:220px;height:40px;margin:0 0 50px;user-select:none}</style>
<button id="item">${name} item</button><button id="shelf">${name} shelf</button>
<p id="pace">Drawing at full pace</p><p id="put">Nothing moved</p>${frame}
<script>let frames=0,last=0,from=-1,over=false,next=0;
const draw=now=>{frames++;pace.style.opacity=frames%2?1:.9;if(last&&now-last>500)pace.textContent='${name} draws once a second';last=now;requestAnimationFrame(draw)};requestAnimationFrame(draw);
item.onmousedown=()=>{from=frames;over=false};
onmousemove=event=>{if(from<0)return;cancelAnimationFrame(next);next=requestAnimationFrame(()=>{over=document.elementFromPoint(event.clientX,event.clientY)===shelf})};
onmouseup=()=>{if(from<0)return;cancelAnimationFrame(next);put.textContent='${name} item '+(over?'on the shelf':'dropped')+' after '+(frames-from)+' frames';from=-1};</script>`;

/**
 * A page shaped as an Angular bookkeeping site's booking form is: its open-item
 * picker opens from a box and an icon that only a click handler makes usable,
 * and its import controls are drawn as text. Around them stands what must get
 * no ref: an app root that listens for every click, wrappers of a real control,
 * a label of a visible field, hidden boxes and plain text.
 */
const PICKER = `<!doctype html><title>Kies een open post</title><button id="choose">Factuur 1001</button>
<script>choose.onclick=()=>{opener.postMessage({type:'select-op',data:'Factuur 1001'},'*');close()}</script>`;
const CLICKABLES = `<!doctype html><title>Factuurbetaling</title>
<style>body{font:18px sans-serif;padding:24px}.hand{cursor:pointer}.eb-icon-search::before{content:"\\e900"}.icon-bin{display:inline-block;width:16px;height:16px;background:#a33}.tile{cursor:pointer;border:1px solid;padding:8px;margin:8px 0}.off{visibility:hidden}</style>
<div id="app"><h1>Factuurbetaling</h1><p>Kies de post die bij deze betaling hoort.</p>
<div id="picker"><div>Selecteer een open post</div></div><span id="icon" class="eb-icon-search hand"></span>
<p>Gekozen: <b id="chosen">niets</b></p>
<div id="lines"><div id="manual">Handmatig invoeren</div><div id="book" class="hand"><span>Geselecteerde regels</span> <b>wegboeken</b></div>
<p><span id="undo" class="hand">Ongedaan maken</span> of <i id="bin" class="hand icon-bin" aria-hidden="true"></i></p></div>
<div class="hand" id="wrap"><button id="save">Opslaan</button></div>
<div class="tile" id="card"><h2>Bankregel</h2><p>Voorbeeld BV, 12,50 af</p></div>
<div class="tile"><p>Lees de uitleg</p><a href="#uitleg">Uitleg</a></div>
<label class="hand" for="note">Notitie</label><input id="note">
<label for="agree">Akkoord</label><input id="agree" type="checkbox" style="display:none">
<div class="hand off" id="hidden">Verborgen</div>
<p>Alleen tekst.</p><p id="log"></p></div>
<script>const say=(e,w)=>{log.textContent=w+(e.isTrusted?' met echte invoer':' nagebootst');e.stopPropagation()};
const pick=e=>{say(e,e.currentTarget.id);chosen.textContent='niets';window.open('/openposten','_blank','popup,width=600,height=400')};
picker.addEventListener('click',pick);icon.addEventListener('click',pick);
manual.addEventListener('click',e=>say(e,'manual'));
lines.addEventListener('click',e=>say(e,e.target.closest('.hand')?.id??'lines'));
card.addEventListener('click',e=>say(e,'card'));
wrap.addEventListener('click',()=>{});app.addEventListener('click',()=>{});
addEventListener('message',e=>{if(e.data.type==='select-op')chosen.textContent=e.data.data});</script>`;

/** A result list whose only links and buttons stand inside its headings. */
const RESULTS = `<!doctype html><title>Search results</title>
<style>body{font:18px sans-serif;padding:24px}</style>
<h1>Results for lamp</h1>
<h2><a href="/lamp?from=list">Desk lamp</a></h2><p>A lamp for a desk.</p>
<h2><span>Floor lamp</span> <button id="save">Save</button></h2><p id="saved">Not saved</p>
<h2>About these results</h2>
<script>save.onclick=e=>{saved.textContent=e.isTrusted?'Saved with real input':'Imitated'}</script>`;
const LAMP = `<!doctype html><title>Desk lamp</title><h1>Desk lamp, 40 euros</h1>`;

type Act = (method: keyof CrewmateBrowser, input?: unknown) => Promise<{ text: string }>;
type Bench = { app: ElectronApplication; url: string; evidence: string; call: Act };

/**
 * The real core delegate and Electron host inside the hermetic launcher, not a
 * stand-in. The small bundle is test-only and gives the test no new production
 * IPC or model tool.
 */
async function withActions(
  pages: Record<string, string | ((port: number) => string)>,
  info: TestInfo,
  use: (bench: Bench) => Promise<void>,
): Promise<void> {
  const dir = scratchDir("miko-crew-browser-actions-");
  const require = createRequire(import.meta.url);
  const fromVite = createRequire(require.resolve("vite"));
  const { build } = fromVite("esbuild") as { build: (options: unknown) => Promise<unknown> };
  const bundle = join(dir, "probe.cjs");
  await build({
    stdin: {
      contents: `export { TaskBrowsers } from './src/core/browser/taskBrowsers'; export { createTaskBrowserHost } from './src/main/host/taskBrowser';`,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    define: importMetaOf(bundle),
    external: ["electron"],
    tsconfig: "tsconfig.node.json",
    outfile: bundle,
  });
  let port = 0;
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://site").pathname;
    const page = pages[path] ?? "";
    res
      .setHeader("content-type", "text/html; charset=utf-8")
      .end(typeof page === "function" ? page(port) : page);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no site address");
  port = address.port;
  const url = `http://127.0.0.1:${port}/`;
  const launched = await launchApp();
  const transcript: string[] = [];
  const evidence = process.env.FM_ACTION_EVIDENCE ?? info.outputPath("pictures");
  try {
    await launched.app.evaluate(
      async ({ app }, input) => {
        const { createRequire } = process.getBuiltinModule("node:module");
        const require = createRequire(`${app.getAppPath()}/package.json`);
        const { TaskBrowsers, createTaskBrowserHost } = require(input.bundle);
        (globalThis as typeof globalThis & { __actionProbe: TaskBrowsers }).__actionProbe =
          new TaskBrowsers({
            host: createTaskBrowserHost(),
            evidenceDir: () => input.evidence,
          });
      },
      { bundle, evidence: resolve(evidence) },
    );
    const call: Act = async (method, input = {}) => {
      const result = await launched.app.evaluate(
        async (_electron, args) => {
          const probe = (globalThis as typeof globalThis & { __actionProbe: TaskBrowsers })
            .__actionProbe;
          const driver = probe.forTask("actions");
          const invoke = driver[args.method] as (input: unknown) => Promise<{ text: string }>;
          return invoke(args.input);
        },
        { method, input },
      );
      transcript.push(`${method} ${JSON.stringify(input)}\n${result.text}`);
      return result as { text: string };
    };
    await use({ app: launched.app, url, evidence, call });
  } finally {
    writeFileSync(info.outputPath("actions-transcript.txt"), transcript.join("\n\n"));
    await launched.app.evaluate(() =>
      (globalThis as typeof globalThis & { __actionProbe: TaskBrowsers }).__actionProbe.closeAll(),
    );
    await launched.close();
    await closeSite(server);
  }
}

test("guarded browser actions use real input and photograph one element", async ({
  browserName,
}, info) => {
  void browserName;
  test.setTimeout(120_000);
  // The drag's own lists: one on the page, one in a frame from another site.
  const lists = {
    "/list": (port: number) =>
      slowList(
        "Page",
        // biome-ignore lint/plugin/e2e-frame-door: the site's own frame is this journey's subject, read by the crewmate's browser, never by the spec.
        `<iframe title="Another site" width="500" height="300" src="http://localhost:${port}/frame-list"></iframe>`,
      ),
    "/frame-list": slowList("Frame"),
  };
  await withActions({ "/": SITE, ...lists }, info, async ({ app, url, evidence, call }) => {
    const { port } = new URL(url);
    let outline = (await call("navigate", { url })).text;
    const ref = (name: string) => {
      const found = outline
        .split("\n")
        .find((line) => line.includes(`"${name}"`))
        ?.match(/\[(g\d+:e\d+)\]/)?.[1];
      if (!found) throw new Error(`No ref for ${name}: ${outline}`);
      return found;
    };
    await call("capture", { name: "actions-initial" });
    await call("act", { action: "hover", ref: ref("Show menu") });
    expect(await pageSays(app, url, "menu")).toBe("Menu opened");
    outline = (await call("inspect")).text;
    expect(outline).toContain("Menu opened");
    await call("capture", { name: "hover-after" });
    await call("act", {
      action: "fill",
      fields: [
        { ref: ref("Name"), text: "Ada" },
        { ref: ref("City"), text: "Paris" },
      ],
    });
    expect(await pageSays(app, url, "name", "value")).toBe("Ada");
    expect(await pageSays(app, url, "city", "value")).toBe("Paris");
    await call("act", { action: "drag", ref: ref("Drag item"), to: ref("Drop here") });
    expect(await pageSays(app, url, "result")).toBe("Dropped with real input");
    await call("capture", { name: "actions-after" });
    const picture = await call("capture", { name: "element-after", ref: ref("Drop here") });
    expect(picture.text).toContain("Saved");
    const png = readFileSync(join(evidence, "element-after.png"));
    // PNG dimensions demonstrate a crop, not the page-sized photograph.
    expect(png.readUInt32BE(16)).toBeGreaterThan(0);
    expect(png.readUInt32BE(16)).toBeLessThan(TASK_BROWSER_PAGE.width);
    const bottom = (await call("act", { action: "scroll", direction: "bottom" })).text;
    expect(bottom).toContain("End of page");
    expect(bottom).not.toContain('button "Show menu"');
    await call("capture", { name: "bottom-after" });
    const top = (await call("act", { action: "scroll", direction: "top" })).text;
    expect(top).toContain('button "Show menu"');
    expect(top).not.toContain('button "End of page"');
    await call("capture", { name: "top-after" });
    outline = (await call("navigate", { url: `${url}?native` })).text;
    await call("act", { action: "drag", ref: ref("Drag item"), to: ref("Drop here") });
    expect(await pageSays(app, url, "result")).toBe("Dropped with native drag");
    const stale = ref("Name");
    outline = (await call("navigate", { url: `${url}?new-page` })).text;
    expect(
      (
        await call("act", {
          action: "fill",
          fields: [
            { ref: ref("City"), text: "Changed" },
            { ref: stale, text: "wrong" },
          ],
        })
      ).text,
    ).toContain("ref");
    expect(await pageSays(app, url, "city", "value")).toBe("");

    // Intent, INF-17519: a drag never waits for a frame at each of its moves,
    // on the page and in a frame from another site, and the page still draws
    // where the drag went before the release. Another
    // desktop may draw a hidden page at full pace, with no slow page to wait for.
    if (process.platform === "linux") {
      await call("navigate", { url: `http://localhost:${port}/frame-list` });
      await call("navigate", { url: `${url}list` });
      for (const name of ["Page", "Frame"]) {
        await expect
          .poll(async () => {
            outline = (await call("inspect")).text;
            return outline;
          })
          .toContain(`${name} draws once a second`);
        const moved = await call("act", {
          action: "drag",
          ref: ref(`${name} item`),
          to: ref(`${name} shelf`),
        });
        outline = (await call("inspect")).text;
        const [, where, frames] =
          outline.match(new RegExp(`${name} item (on the shelf|dropped) after (\\d+) frames`)) ??
          [];
        expect(where, moved.text).toBe("on the shelf");
        // The drag sends twelve moves; the frames are the two it waits for
        // before the release and at most one the page was already due.
        expect(Number(frames), outline).toBeLessThanOrEqual(3);
      }
    }
    await call("close");
  });
});

test("clicks boxes and icons that only a click handler or a pointer cursor makes usable", async ({
  browserName,
}, info) => {
  void browserName;
  test.setTimeout(120_000);
  await withActions({ "/": CLICKABLES, "/openposten": PICKER }, info, async (bench) => {
    const { app, url, call } = bench;
    const opened = (await call("navigate", { url })).text;
    await call("capture", { name: "clickables" });
    const refs = opened.split("\n").flatMap((line) => {
      const found = /\[(g\d+:e\d+)\]/.exec(line)?.[1];
      const words = /"([^"]+)"/.exec(line)?.[1] ?? /\(class: ([^)]+)\)/.exec(line)?.[1] ?? "";
      return found ? [{ ref: found, words }] : [];
    });
    const ref = (words: string) => {
      const found = refs.find((one) => one.words === words)?.ref;
      if (!found) throw new Error(`No ref for ${words}: ${opened}`);
      return found;
    };
    // Each control once, and nothing else: no root, wrapper, label, hidden box or plain text.
    expect(refs.map((one) => one.words)).toEqual([
      "Selecteer een open post",
      "eb-icon-search hand",
      "Handmatig invoeren",
      "Geselecteerde regels wegboeken",
      "Ongedaan maken",
      "hand icon-bin",
      "Opslaan",
      // The bank line's box, whose words read beneath it.
      "",
      "Uitleg",
      "Notitie",
      "Akkoord",
    ]);

    // The box opens the picker, whose choice comes back to the form.
    for (const [control, id] of [
      ["Selecteer een open post", "picker"],
      ["eb-icon-search hand", "icon"],
    ] as const) {
      const picker = (await call("act", { action: "click", ref: ref(control) })).text;
      const choose = /button "Factuur 1001" \[(g\d+:e\d+)\]/.exec(picker)?.[1];
      expect(choose, picker).toBeDefined();
      await call("act", { action: "click", ref: choose });
      await expect.poll(async () => (await call("inspect")).text).toContain('text "Factuur 1001"');
      expect(await pageSays(app, url, "log")).toBe(`${id} met echte invoer`);
    }
    for (const [control, id] of [
      ["Handmatig invoeren", "manual"],
      ["Geselecteerde regels wegboeken", "book"],
      // Neither of these is in the accessibility tree.
      ["Ongedaan maken", "undo"],
      ["hand icon-bin", "bin"],
      ["", "card"],
    ] as const) {
      await call("act", { action: "click", ref: ref(control) });
      expect(await pageSays(app, url, "log")).toBe(`${id} met echte invoer`);
    }
    await call("capture", { name: "clickables-after" });
    await call("close");
  });
});

// INA-560: a crewmate could read such a list and open nothing on it.
test("clicks the links and buttons that stand inside headings", async ({ browserName }, info) => {
  void browserName;
  test.setTimeout(120_000);
  await withActions({ "/": RESULTS, "/lamp": LAMP }, info, async ({ app, url, call }) => {
    const opened = (await call("navigate", { url })).text;
    await call("capture", { name: "headings" });
    const ref = (control: string) => {
      const found = opened
        .split("\n")
        .find((line) => line.trimStart().startsWith(control))
        ?.match(/\[(g\d+:e\d+)\]/)?.[1];
      if (!found) throw new Error(`No ref for ${control}: ${opened}`);
      return found;
    };
    expect(opened).toContain("→ /lamp?from=list");
    // The link and the button, and nothing else: a plain heading has nothing to click.
    expect(opened.match(/\[g\d+:e\d+\]/g)).toHaveLength(2);
    await call("act", { action: "click", ref: ref('button "Save"') });
    expect(await pageSays(app, url, "saved")).toBe("Saved with real input");
    const followed = (await call("act", { action: "click", ref: ref('link "Desk lamp"') })).text;
    expect(followed).toContain('heading "Desk lamp, 40 euros"');
    await call("capture", { name: "headings-after" });
    await call("close");
  });
});
