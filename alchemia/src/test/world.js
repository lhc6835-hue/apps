import { workshopBg, cauldronSprite, mortarSprite, alembicSprite, SHOP, logo, mapBg, placeBg } from "../art/world.js";
import { portrait } from "../art/people.js";
import { PEOPLE, PLACES } from "../data.js";
const which = location.hash.slice(1) || "shop";
const c = document.createElement("canvas"); c.width = 480; c.height = 270;
c.style.cssText = "image-rendering:pixelated;width:1440px";
document.body.appendChild(c);
const x = c.getContext("2d");
if (which === "shop") {
  x.drawImage(workshopBg(), 0, 0);
  SHOP.customersX.forEach((cx, i) => x.drawImage(portrait(PEOPLE[i * 3].look, i), cx - 20, SHOP.customerY));
  x.drawImage(workshopBg(), 0, SHOP.counterY, 300, 28, 0, SHOP.counterY, 300, 28);
  const m = mortarSprite(), k = cauldronSprite(), a = alembicSprite();
  x.drawImage(m, SHOP.mortar.x - 20, 238 - 33); x.drawImage(k, SHOP.cauldron.x - 40, 214 - 12); x.drawImage(a, SHOP.alembic.x - 23, 246 - 71);
} else if (which === "logo") { x.fillStyle = "#120c10"; x.fillRect(0, 0, 480, 270); const L = logo(); x.drawImage(L, 240 - L.width / 2, 70); }
else if (which === "map") x.drawImage(mapBg(), 0, 0);
else x.drawImage(placeBg(PLACES.find((p) => p.id === which)), 0, 0);
