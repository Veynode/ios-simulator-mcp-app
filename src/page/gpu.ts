/** All of the picture on all of the canvas, read as the decoder left it: nothing is copied before. */
const CODE = `
struct Corner { @builtin(position) place: vec4f, @location(0) at: vec2f }
@vertex fn corner(@builtin(vertex_index) i: u32) -> Corner {
  let at = vec2f(f32(i & 1u), f32(i >> 1u));
  return Corner(vec4f(at * vec2f(2, -2) + vec2f(-1, 1), 0, 1), at);
}
@group(0) @binding(0) var picture: texture_external;
@group(0) @binding(1) var between: sampler;
@fragment fn color(corner: Corner) -> @location(0) vec4f {
  return vec4f(textureSampleBaseClampToEdge(picture, between, corner.at).rgb, 1);
}`;

/** A white picture, in the form that a decoder gives. */
function whitePicture(): VideoFrame {
  const [side, all] = [16, 16 * 16];
  const data = new Uint8Array(all * 1.5).fill(235, 0, all).fill(128, all);
  return new VideoFrame(data, { format: "NV12", codedWidth: side, codedHeight: side, timestamp: 0 });
}

export type Gpu = {
  /** What draws on this canvas. Undefined: it cannot. */
  on: (canvas: HTMLCanvasElement) => ((picture: VideoFrame) => void) | undefined;
  close: () => void;
};

/**
 * Draws with WebGPU. Undefined: this browser has none, or it does not draw what it is given. `gone` is called at the
 * first thing that goes wrong later, maybe more than once: nothing it has drawn is sure to be there then.
 */
export async function openGpu(gpu: GPU, gone: () => void): Promise<Gpu | undefined> {
  const adapter = await gpu.requestAdapter();
  if (!adapter) return undefined;
  const device = await adapter.requestDevice();
  void device.lost.then(gone);
  // What is wrong with a drawing is only said here, a moment after it.
  device.addEventListener("uncapturederror", gone);

  const format = gpu.getPreferredCanvasFormat();
  const module = device.createShaderModule({ code: CODE });
  const pipeline = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: { module },
    fragment: { module, targets: [{ format }] },
    primitive: { topology: "triangle-strip" },
  });
  const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const drawOn = (texture: GPUTexture, picture: VideoFrame, after?: (commands: GPUCommandEncoder) => void) => {
    const commands = device.createCommandEncoder();
    const pass = commands.beginRenderPass({
      colorAttachments: [{ view: texture.createView(), loadOp: "clear", storeOp: "store" }],
    });
    pass.setPipeline(pipeline);
    const entries = [
      { binding: 0, resource: device.importExternalTexture({ source: picture }) },
      { binding: 1, resource: sampler },
    ];
    pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }));
    pass.draw(4);
    pass.end();
    after?.(commands);
    device.queue.submit([commands.finish()]);
  };

  /** Whether a picture comes out as it went in: one that stays black would say nothing. */
  const isRight = async () => {
    const size = [1, 1];
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC;
    const texture = device.createTexture({ size, format, usage });
    const buffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const picture = whitePicture();
    drawOn(texture, picture, (commands) => commands.copyTextureToBuffer({ texture }, { buffer }, size));
    picture.close();
    await buffer.mapAsync(GPUMapMode.READ);
    const drawn = new Uint8Array(buffer.getMappedRange()).every((part) => part > 250);
    texture.destroy();
    buffer.destroy();
    return drawn;
  };
  if (!(await isRight())) {
    device.destroy();
    return undefined;
  }
  return {
    on: (canvas) => {
      const context = canvas.getContext("webgpu");
      context?.configure({ device, format, alphaMode: "opaque" });
      return context ? (picture) => drawOn(context.getCurrentTexture(), picture) : undefined;
    },
    close: () => device.destroy(),
  };
}
