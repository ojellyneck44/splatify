# Body model

`body.json` and `body.bin`: an adult human body shape model (mean shape and 12 principal shapes, a 17-bone skeleton and
skin weights), used by js/bodyfit.js to fit a scanned person (posable figures: joints, and arms the camera never saw).

Built by scripts/models/build-body.mjs from:

- **MakeHuman** assets (base mesh, macro targets, rig and weights) as adapted in MPFB2: CC0 1.0 Universal.
  https://static.makehumancommunity.org/ · https://github.com/makehumancommunity/mpfb2/
- **Anny** by NAVER Corp., whose way of blending the macro targets (phenotype interpolation) the build follows:
  Copyright (C) 2025 NAVER Corp., Apache License 2.0. https://github.com/naver/anny

Anny's optional SMPL-X topology (non-commercial) is not used.
