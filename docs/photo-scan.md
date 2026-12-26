# Krishna Mandir photo scan

Open **Explore 3D photo scan** on the virtual tour start screen, or visit `/scan/index.html` under the application base URL. The scan loads on demand. WebGL 2 renders the learned colours under the original daylight. The walkthrough and marker AR continue to use the existing GLB, lights and weather.

Select **Base** for the lattice beside the entrance, **Steps** for the guardian lions, **Roof** for the upper balconies, or **Spire** for the gold finial. Drag horizontally to orbit and vertically to look up or down. Pinch or scroll to change the field of view. With the canvas focused, use the arrows, +, − and Home. The circular arrow in the bottom bar toggles rotation.

## Reconstruction

- 176 of the 181 manifest photos were available. COLMAP registered all 166 exterior shots and eight detail shots. The two isolated carving close-ups had insufficient matches for reliable poses.
- A separate set of 29 guardian lion close-ups brought the total to 203 registered photographs. The extended alignment contains 62,002 triangulated points with a mean reprojection error of 0.63 px. This measures image alignment. Dimensions are in relative units.
- [Brush](https://github.com/ArthurBrussee/brush) trained degree-one 3D Gaussian splats on calibrated and exposure-adjusted copies. The main structure comes from step 10,150. Targeted training on an RTX 3050 refined the staircase using visible tread edges and the tower using stereo matches and silhouettes from 56 views.
- The roof pass used 117 views and 51 selected silhouettes. The base pass used 107 views. People were masked using the [OpenCV Zoo YOLOX detector](https://github.com/opencv/opencv_zoo/tree/main/models/object_detection_yolox) and additional exclusions. The cleaned model contains 1,174,621 splats, with Y up and the stairs facing +Z.
- **Interpretation.** The front-left lattice, parts of the upper bands beside the entrance, several paving sections and much of the lowest side and rear course reuse corresponding stonework from the same building. Treat these as visual approximations. The photographs do not establish the exact carvings or wear there. Some softness remains around the roof recesses, stair edges and lower corners. The splats contain no collision mesh.

## Updating the viewer asset

The export utility uses NumPy. To reproduce the viewer asset from the refined, cropped PLY, run from the repository root and substitute the path to that file.

```sh
python cv-tools/export_krishna_scan.py /path/to/final/krishna-mandir.ply /tmp/temple --already-cropped
cp /tmp/temple/krishna-scan.bin backend/assets/models/krishna-scan.bin
```

Omit `--already-cropped` to apply the temple crop to a full scene in the same frame. A new reconstruction in another coordinate system needs registration before reusing the crop and camera settings.

Each 32-byte little-endian record holds XYZ as three floats, RGB and opacity as four bytes, a signed normalized WXYZ quaternion, three unsigned log₂ scales (divide by 16 and subtract 12), then nine signed normalized spherical harmonic coefficients grouped by basis and colour. The editable PLY retains the full-precision fields. The 37.6 MB binary groups nearby splats in Morton order. The viewer skips groups outside the enlarged field of view before sorting. The existing assets route and static build serve the same model. No source photographs are needed at runtime.
