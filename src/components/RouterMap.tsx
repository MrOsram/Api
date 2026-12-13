interface Props {
  busy: boolean;
  keyLabel: string;
  model: string;
  verified: boolean;
}

/**
 * Hand-inked switchboard: your key → MiaRouter → the model.
 * The dashed path only flows while a request is in flight.
 */
export default function RouterMap({ busy, keyLabel, model, verified }: Props) {
  const flowClass = busy ? "flow" : "";
  const ink = "#171512";
  const lajvard = "#1d3f8f";

  return (
    <div className="relative overflow-hidden border-y border-rule bg-paper-2/70">
      <svg
        viewBox="0 0 760 148"
        className="block h-[148px] w-full"
        role="img"
        aria-label="نمودار مسیر درخواست: کلید شما به روتر MiaRouter و مدل"
      >
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0 0 L10 5 L0 10 z" fill={ink} />
          </marker>
          <g id="node">
            <rect x="0" y="0" width="150" height="54" fill="#f3ede1" stroke={ink} strokeWidth="1.6" />
            <path d="M0 8 L8 0 M142 0 L150 8 M150 46 L142 54 M8 54 L0 46" stroke={ink} strokeWidth="1.6" fill="none" />
          </g>
        </defs>

        {/* baseline grid, like graph paper */}
        <g stroke="#8a8172" strokeWidth="0.5" opacity="0.35">
          {Array.from({ length: 13 }, (_, i) => (
            <line key={i} x1={i * 64} y1="0" x2={i * 64} y2="148" />
          ))}
          <line x1="0" y1="118" x2="760" y2="118" />
        </g>

        {/* node 1 — the user's key (right, because RTL) */}
        <g transform="translate(596 34)">
          <use href="#node" />
          <text x="75" y="24" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="12" fill={ink}>
            {keyLabel}
          </text>
          <text x="75" y="42" textAnchor="middle" fontFamily="Vazirmatn, sans-serif" fontSize="11" fill="#8a8172">
            کلید شما
          </text>
        </g>

        {/* node 2 — the router */}
        <g transform="translate(305 34)">
          <rect x="0" y="0" width="150" height="54" fill={busy ? "#e8e6f6" : "#f3ede1"} stroke={lajvard} strokeWidth="2" />
          <path d="M0 8 L8 0 M142 0 L150 8 M150 46 L142 54 M8 54 L0 46" stroke={lajvard} strokeWidth="1.6" fill="none" />
          <text x="75" y="24" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="11.5" fill={lajvard}>
            miarouter
          </text>
          <text x="75" y="42" textAnchor="middle" fontFamily="Vazirmatn, sans-serif" fontSize="11" fill="#8a8172">
            روتر /v1
          </text>
        </g>

        {/* node 3 — the model (left) */}
        <g transform="translate(14 34)">
          <use href="#node" />
          <text x="75" y="24" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="11.5" fill={ink}>
            {model.length > 20 ? model.slice(0, 19) + "…" : model}
          </text>
          <text x="75" y="42" textAnchor="middle" fontFamily="Vazirmatn, sans-serif" fontSize="11" fill="#8a8172">
            مدل مقصد
          </text>
        </g>

        {/* links */}
        <path
          d="M596 61 H455"
          stroke={ink}
          strokeWidth="1.6"
          fill="none"
          markerEnd="url(#arrow)"
          className={flowClass}
          strokeDasharray={busy ? undefined : "6 8"}
          opacity={busy ? 1 : 0.55}
        />
        <path
          d="M305 61 H164"
          stroke={lajvard}
          strokeWidth="1.6"
          fill="none"
          markerEnd="url(#arrow)"
          className={flowClass}
          strokeDasharray={busy ? undefined : "6 8"}
          opacity={busy ? 1 : 0.55}
        />

        {/* provider fan under the router */}
        <g stroke="#8a8172" strokeWidth="1" fill="none" opacity="0.7">
          <path d="M380 88 V104 H316 M380 104 H444" />
          <path d="M316 104 V112 M380 104 V112 M444 104 V112" />
        </g>
        <g fontFamily="IBM Plex Mono, monospace" fontSize="9" fill="#8a8172" textAnchor="middle">
          <text x="316" y="126">openai</text>
          <text x="380" y="126">anthropic</text>
          <text x="444" y="126">moonshot</text>
        </g>

        {/* live indicator */}
        <circle cx="526" cy="61" r="4" fill={busy ? "#b4351f" : "#8a8172"}>
          {busy && <animate attributeName="opacity" values="1;0.3;1" dur="0.9s" repeatCount="indefinite" />}
        </circle>

        {/* verification stamp */}
        {verified && (
          <g className="stamp" transform="translate(640 104) rotate(-5)" opacity="0.92">
            <rect x="0" y="0" width="94" height="30" fill="none" stroke="#b4351f" strokeWidth="2" />
            <rect x="4" y="4" width="86" height="22" fill="none" stroke="#b4351f" strokeWidth="0.8" />
            <text
              x="47"
              y="21"
              textAnchor="middle"
              fontFamily="Vazirmatn, sans-serif"
              fontSize="14"
              fontWeight="700"
              fill="#b4351f"
            >
              تأیید
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
