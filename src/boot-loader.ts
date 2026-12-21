/* Boot loader entry (tiny on purpose): kicks off the real Three.js WebGL2
   loader chunk in parallel, then returns immediately so the main app
   bundle is never blocked behind Three.js. The CSS logo layers in
   index.html paint the first frame; the WebGL canvas replaces them on
   its first frame. On fast loads the app may mount first — then the
   loader chunk finds no #boot and no-ops. */
if (document.getElementById("boot")) {
  void import("./boot-three").catch(() => {
    /* WebGL2 unavailable / chunk failed: CSS logo loader stays. */
  });
}
