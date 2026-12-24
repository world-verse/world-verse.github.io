// Empty links return to the canonical project homepage.
const resources = {
  arxiv: 'https://arxiv.org/abs/2612.39578',
  pdf: 'assets/WorldVerse.pdf',
  github: 'https://github.com/YuxueYang1204/WorldVerse',
  huggingface: 'https://huggingface.co/Yuppie1204/WorldVerse',
  modelscope: 'https://modelscope.cn/models/Yuppie1204/WorldVerse',
  bilibili: 'https://www.bilibili.com/video/BV1puUXzoEcJ',
  youtube: 'https://youtu.be/TS6JEPuj6jw',
};

// The public site loads videos and scene data from Hugging Face. An empty base uses local files.
const assetRoot = 'https://huggingface.co/datasets/Yuppie1204/WorldVerse-Demo/resolve/main/';
function setVideoSource(video, path) {
  // Comparison canvases need origin-clean video frames, including after a CDN redirect.
  if (assetRoot) video.crossOrigin = 'anonymous';
  video.src = assetRoot + path;
}
