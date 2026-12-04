# Face model

`face.json` and `face.bin`: a human head and face shape model (the average head with its eyeballs, its first 50 shape and
first 10 expression components, and how much each point belongs to the face), used by js/face.js to give people's 3D
models a clearer face: the model is fitted to the scanned head and its fine detail drawn onto the scan's face.

Built by scripts/models/build-face.mjs from **FLAME 2023 Open**, Max Planck Institute for Intelligent Systems,
licensed under the Creative Commons Attribution 4.0 International License (CC BY 4.0,
https://creativecommons.org/licenses/by/4.0/). Changes: components cut to the first 50 shape and 10 expression ones,
stored as 16-bit integers, and a face weight added to each point. https://flame.is.tue.mpg.de

T. Li, T. Bolkart, M. J. Black, H. Li and J. Romero. Learning a model of facial shape and expression from 4D scans.
ACM Transactions on Graphics (Proc. SIGGRAPH Asia), 2017.
