'use strict';

window.nsDesignMask = (() => {
    const runtime = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
    // U²-Net portable model (Apache 2.0), mirrored by Edge Tools.
    const model = 'https://huggingface.co/edgetools/u2netp/resolve/main/u2netp.onnx';
    const expected = '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8';
    const size = 320, plane = size * size;
    let engine;

    function surface(width, height, read = false) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        return canvas.getContext('2d', {willReadFrequently: read});
    }

    async function initialize() {
        const [ort, response] = await Promise.all([
            import(runtime + 'ort.wasm.min.mjs'),
            fetch(model, {signal: AbortSignal.timeout(90000)})
        ]);
        if (!response.ok) throw Error('The background removal model could not be downloaded.');
        const bytes = await response.arrayBuffer();
        const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
            byte => byte.toString(16).padStart(2, '0')).join('');
        if (digest !== expected) throw Error('The background removal model failed its download check.');
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.wasmPaths = runtime;
        const session = await ort.InferenceSession.create(bytes, {executionProviders: ['wasm']});
        return {ort, session};
    }

    async function cutout(image, progress) {
        if (!engine) {
            progress('Downloading the background removal model…');
            engine = initialize().catch(error => { engine = null; throw error; });
        }
        const {ort, session} = await engine;
        progress('Removing the background…');
        const input = surface(size, size, true);
        input.fillStyle = '#fff';
        input.fillRect(0, 0, size, size);
        input.drawImage(image, 0, 0, size, size);
        const pixels = input.getImageData(0, 0, size, size).data;
        const tensor = new Float32Array(plane * 3);
        const mean = [0.485, 0.456, 0.406], deviation = [0.229, 0.224, 0.225];
        let high = 1;
        for (let i = 0; i < pixels.length; i++) if (i % 4 !== 3) high = Math.max(high, pixels[i]);
        for (let channel = 0; channel < 3; channel++)
            for (let i = 0; i < plane; i++)
                tensor[channel * plane + i] = (pixels[i * 4 + channel] / high - mean[channel]) / deviation[channel];
        const output = await session.run({[session.inputNames[0]]: new ort.Tensor('float32', tensor, [1, 3, size, size])},
            [session.outputNames[0]]);
        const scores = output[session.outputNames[0]].data;
        let lo = Infinity, hi = -Infinity;
        for (const value of scores) { lo = Math.min(lo, value); hi = Math.max(hi, value); }
        if (scores.length !== plane || !Number.isFinite(hi - lo) || hi - lo < 0.0001)
            throw Error('Could not find a clear foreground in this image.');
        const mask = input.createImageData(size, size);
        for (let i = 0; i < plane; i++) mask.data[i * 4 + 3] = 255 * (scores[i] - lo) / (hi - lo);
        input.putImageData(mask, 0, 0);
        const result = surface(image.naturalWidth, image.naturalHeight);
        result.drawImage(image, 0, 0);
        result.globalCompositeOperation = 'destination-in';
        result.drawImage(input.canvas, 0, 0, result.canvas.width, result.canvas.height);
        return result.canvas.toDataURL('image/png');
    }
    return {cutout};
})();
