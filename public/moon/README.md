# Moon textures

Surface maps for the Moon Phase Explorer, from NASA's CGI Moon Kit
(Scientific Visualization Studio, visualization #4720):
https://svs.gsfc.nasa.gov/4720

- `moon-color-2k.jpg.b64.txt` — LROC WAC colour mosaic (`lroc_color_2k.jpg`,
  2048×1024), recompressed at quality 80.
- `moon-color-1k.jpg.b64.txt` — the same map at 1024×512 for small screens
  and data-saver connections.
- `moon-height-1k.jpg.b64.txt` — LOLA elevation map (`ldem_3_8bit.jpg`),
  downscaled to 512×256; used for terminator bump shading.

Credit: NASA's Scientific Visualization Studio, CGI Moon Kit;
LROC: NASA/GSFC/Arizona State University; LOLA: NASA/GSFC.
NASA material is not subject to copyright in the United States.

The files are stored base64-encoded as text because this repository's
asset pipeline is text-only; the explorer fetches and decodes them in the
browser at runtime. They are equirectangular maps centred on 0° longitude
with north at the top.
- `earth-color-1k.jpg.b64.txt` — NASA Blue Marble Next Generation
  (July base map, world.200407.3x5400x2700.jpg via NASA Earth
  Observatory / GSFC), downscaled to 1024×512 with a soft procedural
  cloud layer composited for the orbital view.
- `sun-disc-512.jpg.b64.txt` — NASA SDO/HMI continuum full-disc image
  (latest_1024_HMIIC.jpg, NASA/Goddard SDO), cropped to the disc and
  downscaled to 512×512 for the orbital view.
