# WorldVerse

[Any Views To Compose, One World To Traverse](https://world-verse.github.io/)

The project page includes the 1080p film, 12 interactive demonstrations, the abstract and three figures. GitHub Pages serves the interface, reference images, thumbnails and figures. A public Hugging Face dataset serves the film, demo videos and scene data. FPV footage by [Joshua Turner](https://www.youtube.com/@joshuaturner).

## Preview and publish

The site runs directly from the repository root. To preview it locally, run `python3 -m http.server 8766 --bind 127.0.0.1` and open [localhost](http://127.0.0.1:8766/).

In **Settings → Pages**, select **Deploy from a branch**, **main** and **/ (root)**. Push changes to `main` to publish them. Keep `.nojekyll` at the root.

The button destinations and the public [Hugging Face dataset](https://huggingface.co/datasets/Yuppie1204/WorldVerse-Demo) URL are configured in `links.js`.

## 3D rendering

The browser renders scenes using an orthographic adaptation of [WebSplatter](https://github.com/websplatter/WebSplatter) on WebGPU. Its MIT notice is included in `assets/renderer/shaders.js`. Rendering code and shaders stay on GitHub Pages. The viewer fetches scene files as data and parses their JSON payloads.

Use HTTPS or a localhost server to try the WebGPU path. Open `?case=a02&stats=1#continuous` to inspect the active renderer for Moon Gate. Devices without hardware WebGPU use a compatible viewer. Opening the HTML directly from disk also uses the fallback.

## Page views

Only the public homepage at [world-verse.github.io](https://world-verse.github.io/) loads the [Free Counters](https://www.free-counters.org/) script in an isolated frame. The footer reads Total, Today and Yesterday from the returned SVG and links to the counter's statistics. Local previews and offline copies leave the public counter inactive.

## Credits

The original media, logos and research paper retain their respective rights. The resource buttons use the [ModelScope icon from LobeHub](https://lobehub.com/icons/modelscope) and brand icons from [Simple Icons](https://simpleicons.org/). Font licenses for DM Sans and Newsreader are included in `assets/`.
