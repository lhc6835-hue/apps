import { portrait } from "../art/people.js";
import { PEOPLE } from "../data.js";
const c = document.createElement("canvas"); c.width = 9 * 46; c.height = 2 * 52;
c.style.cssText = "image-rendering:pixelated;width:" + c.width * 3 + "px";
document.body.appendChild(c);
const x = c.getContext("2d"); x.fillStyle = "#3a3236"; x.fillRect(0, 0, c.width, c.height);
PEOPLE.forEach((p, i) => x.drawImage(portrait(p.look, i), 3 + (i % 9) * 46, 3 + Math.floor(i / 9) * 52));
