import React, { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { say } from "./i18n";

/**
 * Reads QR codes from the camera. Frames are never stored or sent. `onRead`
 * returns true once it has what it needs. `fallback` is a hint at another way in.
 */
export function Scanner({ onRead, fallback }) {
  const video = useRef(),
    [state, setState] = useState("starting");
  // The newest handler, without restarting the camera.
  const read = useRef();
  read.current = onRead;
  useEffect(() => {
    let stream,
      timer,
      active = true;
    (async () => {
      const [{ default: jsQR }, media] = await Promise.all([
        import("jsqr"),
        navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "environment",
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
        }),
      ]);
      stream = media;
      if (!active) return stream.getTracks().forEach((t) => t.stop());
      const el = video.current;
      el.srcObject = stream;
      await el.play();
      setState("ready");
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const look = () => {
        if (!active) return;
        const side = Math.min(el.videoWidth, el.videoHeight);
        if (side) {
          canvas.width = canvas.height = side;
          context.drawImage(
            el,
            (el.videoWidth - side) / 2,
            (el.videoHeight - side) / 2,
            side,
            side,
            0,
            0,
            side,
            side,
          );
          const image = context.getImageData(0, 0, side, side);
          const code = jsQR(image.data, side, side, {
            inversionAttempts: "dontInvert",
          });
          if (code?.data && read.current(code.data)) return;
        }
        timer = setTimeout(look, 120);
      };
      look();
    })().catch((e) => {
      if (active) setState(e.name === "NotAllowedError" ? "denied" : "missing");
    });
    return () => {
      active = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <div className="scanner">
      <video ref={video} muted playsInline aria-label={say("Camera view")} />
      {state === "ready" ? (
        <i aria-hidden="true" />
      ) : (
        <p role="status">
          {state === "starting"
            ? say("Starting the camera…")
            : state === "denied"
              ? say("Camera access is off. Allow it in your browser settings.")
              : say("No camera found.")}{" "}
          {state !== "starting" && fallback}
        </p>
      )}
    </div>
  );
}

/** A camera button with a box to paste into, for people without a camera. */
export function ReadCode({ onRead, button, label, disabled }) {
  const [scanning, setScanning] = useState(false),
    [text, setText] = useState("");
  return (
    <div className="readcode">
      {scanning ? (
        <Scanner
          fallback={say("You can paste the code below.")}
          onRead={(code) => {
            const done = onRead(code);
            if (done) setScanning(false);
            return done;
          }}
        />
      ) : (
        <button
          type="button"
          className="outline"
          disabled={disabled}
          onClick={() => setScanning(true)}
        >
          <Camera size={17} /> {button}
        </button>
      )}
      <form
        className="field paste"
        onSubmit={(e) => {
          e.preventDefault();
          if (onRead(text.trim(), true)) setText("");
        }}
      >
        <label>
          {label}
          <input
            value={text}
            autoComplete="off"
            disabled={disabled}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <button className="outline" disabled={disabled || !text.trim()}>
          {say("Open")}
        </button>
      </form>
    </div>
  );
}
