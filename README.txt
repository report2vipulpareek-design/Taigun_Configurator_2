Automotive WebGL Studio 1.7 — independent static website
=================================================================
This folder is a complete static website. It includes the 3D asset and
local Three.js JavaScript; no ChatGPT Sites, CDN, account, API key or backend.

LOCAL PREVIEW:
  Start the exported standalone Python preview server:
    python preview_server.py
  Or from this folder: python -m http.server 8000 --bind 127.0.0.1
  Open http://127.0.0.1:8000
  Do not open index.html via file:// — browsers restrict local module/asset loading.

DEPLOY:
  Upload the contents of this folder (including all subfolders) to any static
  web host or web server, retaining the relative file paths. Serve index.html
  as the entry point. For example, publish the folder using Cloudflare Pages,
  Netlify, GitHub Pages, or your own Apache/Nginx hosting. No build step.
  Always use HTTPS for public deployment. Use access controls for confidential
  assets: the GLB and textures are downloadable by visitors.

The web viewer is a real-time approximation of the Blender scene. It preserves
supported glTF meshes, transforms, UVs, textures, PBR maps and animation clips.
Native Principled BSDF materials export best; selected paint/glass/lamp materials
have web-native effects. Area lights use finite rectangular emitters and approximate analytic specular.
Reflection cards are independent, reflection-only environment captures sourced from Blender card materials. Cycles-only shaders, exact GI, arbitrary drivers,
geometry-node simulation and compositor graphs are not automatically reproduced.
Author-only lighting and camera settings are read from config.json. Reset on
the website resets customer choices only. Tune and export author settings in
Live Studio. Camera distance limits apply to the orbit target, not focal length.
The export captures the current evaluated frame. Tag generic hinge/pivot nodes
and variant groups in Blender for interactive configuration.
