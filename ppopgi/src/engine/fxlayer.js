// 이펙트 레이어: 직접 만든 pixelfx 이펙트(lib/pixelfx/fx/ppg)를 월드에 띄우고 관리한다.
import { createFx, painterFor } from "./core.js";
import * as confetti from "../../lib/pixelfx/fx/ppg/confetti.js";
import * as firework from "../../lib/pixelfx/fx/ppg/firework.js";
import * as coins from "../../lib/pixelfx/fx/ppg/coins.js";
import * as rays from "../../lib/pixelfx/fx/ppg/rays.js";
import * as boom from "../../lib/pixelfx/fx/ppg/boom.js";
import * as hitspark from "../../lib/pixelfx/fx/ppg/hitspark.js";
import * as poof from "../../lib/pixelfx/fx/ppg/poof.js";
import * as curse from "../../lib/pixelfx/fx/ppg/curse.js";
import * as bolt from "../../lib/pixelfx/fx/ppg/bolt.js";
import * as raincloud from "../../lib/pixelfx/fx/ppg/raincloud.js";
import * as capsulepop from "../../lib/pixelfx/fx/ppg/capsulepop.js";
import * as splash from "../../lib/pixelfx/fx/ppg/splash.js";
import * as dust from "../../lib/pixelfx/fx/ppg/dust.js";
import * as twinkle from "../../lib/pixelfx/fx/ppg/twinkle.js";
import * as dizzy from "../../lib/pixelfx/fx/ppg/dizzy.js";
import * as hearts from "../../lib/pixelfx/fx/ppg/hearts.js";

export const FX = { confetti, firework, coins, rays, boom, hitspark, poof, curse, bolt, raincloud, capsulepop, splash, dust, twinkle, dizzy, hearts };

let seedN = (Math.random() * 1e9) | 0;

export class FxLayer {
  constructor() {
    this.list = [];
  }
  add(name, o = {}) {
    const mod = typeof name === "string" ? FX[name] : name;
    const clean = {};
    for (const k in o) if (o[k] !== undefined) clean[k] = o[k];
    const fx = createFx(mod, { seed: ++seedN, ...clean });
    fx.follow = o.follow ?? null;
    this.list.push(fx);
    return fx;
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i];
      if (f.follow) {
        const [x, y] = f.follow();
        f.options.x = x;
        f.options.y = y;
      }
      f.update(dt);
      if (f.done()) this.list.splice(i, 1);
    }
  }
  drawBack(frame) {
    for (const f of this.list) f.draw(frame, "back");
    painterFor(frame); // 페인터 위치 원상복구
  }
  drawFront(frame) {
    for (const f of this.list) f.draw(frame, "front");
    painterFor(frame);
  }
  clear() {
    this.list.length = 0;
  }
}
