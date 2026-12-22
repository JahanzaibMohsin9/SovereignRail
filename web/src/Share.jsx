import React, { useEffect, useMemo, useState } from "react";
import { Download, ScanLine } from "lucide-react";
import { toFrames } from "./packet";
import { CopyButton, Qr, saveFile } from "./ui";

/** A loop of QR codes, for a request that is too long for one. */
function MovingQr({ text }) {
  const frames = useMemo(() => toFrames(text), [text]);
  const [at, setAt] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setAt((n) => (n + 1) % frames.length), 450);
    return () => clearInterval(timer);
  }, [frames]);
  return (
    <figure className="moving">
      <Qr text={frames[at]} label="Moving QR code of the signing request" />
      <figcaption className="note">
        Part {at + 1} of {frames.length}. Keep the camera on it until every part
        is in.
      </figcaption>
    </figure>
  );
}

/** Three ways to pass a signing request to another device, with no server. */
export default function ShareRequest({ text, program }) {
  const [moving, setMoving] = useState(false);
  return (
    <div className="share">
      {moving && <MovingQr text={text} />}
      <CopyButton
        className="primary wide"
        text={location.origin + "/?guardian#" + text}
        label="Copy request link"
        done="Link copied"
      />
      <div className="actions">
        <button className="outline" onClick={() => setMoving(!moving)}>
          <ScanLine size={16} /> {moving ? "Hide QR code" : "Show QR code"}
        </button>
        <button
          className="outline"
          onClick={() =>
            saveFile(
              `guardian-request-${program}.json`,
              JSON.stringify(
                { format: "sovereignrail-guardian-request", request: text },
                null,
                2,
              ),
              "application/json",
            )
          }
        >
          <Download size={16} /> Save as file
        </button>
      </div>
    </div>
  );
}
