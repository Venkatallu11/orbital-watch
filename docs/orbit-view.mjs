import { horizon } from "./horizon.mjs";
// Orthographic TEME view. Paint the spherical Earth with GMST rotation.
export function orbitView(canvas) {
  const ctx = canvas.getContext("2d"),
    pi = Math.PI,
    tau = 2 * pi;
  let yaw = 0,
    pitch = 0.38,
    zoom = 1,
    path = [],
    point,
    angle,
    scale,
    texture,
    drag;
  const globe = document.createElement("canvas");
  globe.width = globe.height = 360;
  const g = globe.getContext("2d");
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 512;
    const p = c.getContext("2d");
    p.drawImage(img, 0, 0, 1024, 512);
    texture = p.getImageData(0, 0, 1024, 512).data;
    draw();
  };
  img.src =
    "https://cdn.jsdelivr.net/npm/three-globe@2.45.2/example/img/earth-night.jpg";
  let cache = "";
  function earth() {
    const key = [yaw, pitch, angle.toFixed(3), !!texture].join("/");
    if (cache === key) return;
    cache = key;
    const pixels = g.createImageData(360, 360),
      data = pixels.data;
    const s = Math.sin(pitch),
      c = Math.cos(pitch);
    for (let i = 0; i < 360 * 360; i++) {
      const x = ((i % 360) - 179.5) / 180,
        y = (179.5 - Math.floor(i / 360)) / 180;
      const z = Math.sqrt(1 - x * x - y * y);
      if (!(z >= 0)) continue;
      const u = ((Math.atan2(x, z * c - y * s) + yaw - angle) / tau + 2.5) % 1;
      const v = 0.5 - Math.asin(y * c + z * s) / pi;
      const k =
        (Math.floor(u * 1024) + Math.min(511, Math.floor(v * 512)) * 1024) * 4;
      const rim = 1 - z,
        grid = (u * 24) % 1 < 0.018 || (v * 12) % 1 < 0.018 ? 22 : 0;
      for (let j = 0; j < 3; j++)
        data[i * 4 + j] =
          (texture?.[k + j] || 0) * 0.82 +
          grid +
          [5, 26, 53][j] +
          rim ** 3 * [28, 123, 166][j];
      data[i * 4 + 3] = 255;
    }
    g.putImageData(pixels, 0, 0);
  }
  const buffer = document.createElement("canvas");
  let riding = false,
    velocity,
    companions = [];
  function draw() {
    if (!point) return;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const d = Math.min(devicePixelRatio, 2);
    canvas.width = w * d;
    canvas.height = h * d;
    ctx.setTransform(d, 0, 0, d, (w * d) / 2, (h * d) / 2);
    ctx.fillStyle = "#aecdeb88";
    for (let i = 1; i < 185; i++)
      ctx.fillRect(
        w * (Math.sin(i * 2243) * 0.5),
        h * (Math.cos(i * 321) * 0.5),
        1.2,
        1.2,
      );
    if (riding && velocity)
      return horizon(ctx, w, h, point, velocity, angle, texture, buffer);
    const k = (Math.min(w, h) * 0.437 * zoom) / scale,
      r = 6371 * k;
    const project = ({ x, y, z }) => {
      const depth = x * Math.cos(yaw) + y * Math.sin(yaw);
      return [
        (y * Math.cos(yaw) - x * Math.sin(yaw)) * k,
        (depth * Math.sin(pitch) - z * Math.cos(pitch)) * k,
        depth * Math.cos(pitch) + z * Math.sin(pitch),
      ];
    };
    const points = path.map(project);
    const [x, y, z] = project(point);
    for (const front of [false, true]) {
      if (front) {
        earth();
        ctx.shadowBlur = 18;
        ctx.shadowColor = "#3286be";
        ctx.drawImage(globe, -r, -r, 2 * r, 2 * r);
        ctx.shadowBlur = 0;
      }
      for (const other of companions) {
        const [cx, cy, cz] = project(other);
        if (cz >= 0 !== front) continue;
        ctx.fillStyle = other.flag ? "#ffa877" : "#9cdff1c9";
        ctx.fillRect(cx - 1, cy - 1, other.flag ? 3 : 2, other.flag ? 3 : 2);
      }
      ctx.beginPath();
      for (let i = 1; i < points.length; i++) {
        if (points[i][2] >= 0 === front) {
          ctx.moveTo(...points[i - 1].slice(0, 2));
          ctx.lineTo(...points[i].slice(0, 2));
        }
      }
      ctx.lineWidth = 2;
      ctx.strokeStyle = front ? "#63f3d5" : "#438b9d";
      ctx.stroke();
      if (z >= 0 === front) {
        ctx.fillStyle = "#ffc178";
        ctx.shadowColor = "#ffaa46";
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, tau);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
    if (z < 0 && Math.hypot(x, y) < r) {
      ctx.fillStyle = "#ffc178";
      ctx.fillText("Behind Earth · use Face object", 10 - w / 2, h / 2 - 10);
    }
  }
  function face() {
    if (point) {
      yaw = Math.atan2(point.y, point.x);
      pitch = Math.atan2(point.z, Math.hypot(point.x, point.y));
      draw();
    }
  }
  function rotate(dx, dy, factor = 1) {
    yaw -= dx;
    pitch = Math.max(-pi / 2, Math.min(pi / 2, pitch + dy));
    zoom = Math.min(12, Math.max(0.5, zoom * factor));
    draw();
  }
  canvas.onpointerdown = (e) => {
    drag = e;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (drag) {
      rotate(
        (e.clientX - drag.clientX) / 150,
        (e.clientY - drag.clientY) / 150,
      );
      drag = e;
    }
  };
  canvas.onlostpointercapture = () => (drag = null);
  canvas.onwheel = (e) => {
    if (riding) return;
    e.preventDefault();
    rotate(0, 0, Math.exp(-e.deltaY * 0.001));
  };
  canvas.onkeydown = (e) => {
    const args = {
      ArrowLeft: [-0.15, 0],
      ArrowRight: [0.15, 0],
      ArrowDown: [0, 0.15],
      ArrowUp: [0, -0.15],
      "+": [0, 0, 1.2],
      "-": [0, 0, 0.8],
    }[e.key];
    if (args) {
      e.preventDefault();
      rotate(...args);
    }
  };
  new ResizeObserver(draw).observe(canvas);
  return {
    face,
    ride(active) {
      riding = active;
      draw();
    },
    fleet(points) {
      companions = points;
    },
    reset() {
      zoom = 1;
      draw();
    },
    clear() {
      point = null;
      canvas.width = canvas.width;
    },
    update(p, gmst, arc, v) {
      velocity = v;
      point = p;
      angle = gmst;
      if (arc) {
        path = arc;
        scale = Math.max(6371, ...path.map((v) => Math.hypot(v.x, v.y, v.z)));
        zoom = 1;
        face();
        rotate(0.88, 0.12);
      } else draw();
    },
  };
}
