/* Every image input must offer the common image targets. */
import { check, done } from './_dom.mts';
import { isSupported, supportedTargetsFor } from '../src/data/conversions';

const inputs = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'ico', 'avif', 'tiff', 'tif', 'tga', 'ppm', 'pgm', 'pbm', 'jfif'];
const common = ['png', 'jpg', 'webp', 'bmp', 'gif', 'ico', 'icns', 'tiff', 'tga', 'ppm', 'pdf'];
for (const f of inputs) {
  for (const t of common) {
    if (f !== t) check(`${f}->${t}`, isSupported(f, t));
  }
  check(`${f} has targets`, supportedTargetsFor(f).length >= common.length - 1);
}
check('png->gif offered', isSupported('png', 'gif'));
check('png->png not offered', !isSupported('png', 'png'));
done('image matrix');
