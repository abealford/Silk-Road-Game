// Lodestone 0.1.2: the game's entry module. esbuild bundles it (and everything it imports) into one script in the page.
// Modules are listed in the old <script> order. bench.js and three.js stay classic scripts ahead of the bundle.
import './sound.js';
import './geo.js';
import './data.js';
import './world.js';
import './surfaces_data.js';
import './surfaces.js';
import './builders.js';
import './kits.js';
import './square_kit.js';
import './veg_atlas.js';
import './trees.js';
import './skies.js';
import './light_chunks.js';
import './light.js';
import './game.js';
import './econ.js';
import './charcreate.js';
import './icons.js';
import './markets_data.js';
import './markets.js';
import './markets_layer.js';
import './events.js';
import './journey.js';
import './combat.js';
import './views.js';
import './admin.js';
import './lookup.js';
import './caravan.js';
import './encounter.js';
import './placecheck.js';
import './models.js'; // Lodestone 0.1.2: glTF models (models/README.md)
