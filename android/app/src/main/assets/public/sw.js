/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-7e5eb42b'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-512x512.png",
    "revision": "6510d9bc55fae415597a0204ef4834dd"
  }, {
    "url": "pwa-192x192.png",
    "revision": "f1cbc1c13b514583bfc1fdcde5fc471a"
  }, {
    "url": "index.html",
    "revision": "246ae3dca182f34c01322843f3409400"
  }, {
    "url": "favicon.ico",
    "revision": "45f9dfef2b9a7c0555ea4df70e5b57f1"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "e40256116e0b487d9fcaca65c0f62d32"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-DPzseHdf.js",
    "revision": null
  }, {
    "url": "assets/web-DJjx5r6P.js",
    "revision": null
  }, {
    "url": "assets/web-D0dF7QsR.js",
    "revision": null
  }, {
    "url": "assets/purify.es-BQJV6A36.js",
    "revision": null
  }, {
    "url": "assets/index.es-B8ZCMqE3.js",
    "revision": null
  }, {
    "url": "assets/index-DzjOtePT.js",
    "revision": null
  }, {
    "url": "assets/index-BANvrTgn.css",
    "revision": null
  }, {
    "url": "assets/html2canvas-CEUcU-D9.js",
    "revision": null
  }, {
    "url": "assets/aistudio/sw_daac8d4c.js",
    "revision": null
  }, {
    "url": "assets/aistudio/index_09f8b31e.html",
    "revision": null
  }, {
    "url": "assets/aistudio/image_dac38776.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_d905e133.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_c09d8e6e.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_af69a885.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_a07f1509.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_9fdd5bfe.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_9f0bc038.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_9a0f132e.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_88011715.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_7e8c6853.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_73b88556.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_70d754a2.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_5a02d981.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_56d8088d.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_51b4844f.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_4d52bf17.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_427c44bb.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_41f2e4a2.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_406202f8.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_400738e1.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_2baee8eb.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_28331d11.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_25a5b8f3.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_1a30342c.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_173c6f1d.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_12083410.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_10687afa.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_0d2daea0.png",
    "revision": null
  }, {
    "url": "assets/aistudio/image_0c5273d9.png",
    "revision": null
  }, {
    "url": "assets/aistudio/icon-512_72235ad7.png",
    "revision": null
  }, {
    "url": "assets/aistudio/icon-192_da5ecf32.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "e40256116e0b487d9fcaca65c0f62d32"
  }, {
    "url": "pwa-192x192.png",
    "revision": "f1cbc1c13b514583bfc1fdcde5fc471a"
  }, {
    "url": "pwa-512x512.png",
    "revision": "6510d9bc55fae415597a0204ef4834dd"
  }, {
    "url": "manifest.webmanifest",
    "revision": "a15afe066a5a18d46ec5e8d3c009b17d"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));

}));
