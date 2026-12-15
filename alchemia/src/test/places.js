import { placeBg } from "../art/world.js";
import { PLACES } from "../data.js";
const c = document.createElement("canvas"); c.width = 960; c.height = 1080; document.body.appendChild(c);
const x = c.getContext("2d");
PLACES.forEach((p, i) => x.drawImage(placeBg(p), (i % 2) * 480, Math.floor(i / 2) * 270));
