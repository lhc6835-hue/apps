// ALCHEMIA — entry point: fonts, screens, sound unlock.
import { G, mount, start } from "./engine.js";
import { audio } from "./audio.js";
import F11 from "../assets/fonts/Galmuri11.woff2";
import F9 from "../assets/fonts/Galmuri9.woff2";
import F11B from "../assets/fonts/Galmuri11-Bold.woff2";
import { title } from "./scenes/title.js";
import { story } from "./scenes/story.js";
import { map } from "./scenes/map.js";
import { gather } from "./scenes/gather.js";
import { shop } from "./scenes/shop.js";
import { ledger } from "./scenes/ledger.js";
import { store } from "./scenes/store.js";
import { ending } from "./scenes/ending.js";
import * as state from "./state.js";

G.scenes = { title, story, map, gather, shop, ledger, store, ending };
G.onFirstInput = () => audio.unlock();

async function boot() {
  const faces = [new FontFace("Galmuri11", `url(${F11})`), new FontFace("Galmuri9", `url(${F9})`), new FontFace("Galmuri11B", `url(${F11B})`)];
  await Promise.all(faces.map((f) => f.load().then((ff) => document.fonts.add(ff)).catch(() => {})));
  mount();
  if (location.search.includes("debug")) window.__dbg = { G, state };
  const q = new URLSearchParams(location.search);
  if (q.get("scene") && state.hasSave()) state.load();
  start(q.get("scene") || "title", q.get("arg") || undefined);
}
boot();
