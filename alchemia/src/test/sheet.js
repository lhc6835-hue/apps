import { icon } from "../art/icons.js";
import { ITEM_LIST } from "../data.js";
const c = document.createElement("canvas"); c.width = 14 * 20 + 4; c.height = 8 * 20 + 4;
c.style.cssText = "image-rendering:pixelated;width:" + c.width * 4 + "px";
document.body.appendChild(c);
const x = c.getContext("2d"); x.fillStyle = "#2a2028"; x.fillRect(0, 0, c.width, c.height);
ITEM_LIST.forEach((it, i) => { x.fillStyle = (i % 2) ? "#3a3038" : "#342a32"; x.fillRect(2 + (i % 14) * 20, 2 + Math.floor(i / 14) * 20, 20, 20); x.drawImage(icon(it.id), 4 + (i % 14) * 20, 4 + Math.floor(i / 14) * 20); });
