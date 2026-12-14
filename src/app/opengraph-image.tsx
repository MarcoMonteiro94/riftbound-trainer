import { ImageResponse } from "next/og";

export const alt = "Riftbound Trainer — play matches, build decks and practice";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 24,
        padding: 96,
        background: "#0d151b",
        color: "#ece6d6",
      }}
    >
      <div
        style={{
          width: 48,
          height: 48,
          border: "6px solid #d6a446",
          background: "#d6a44622",
          transform: "rotate(45deg)",
        }}
      />
      <div style={{ fontSize: 72, color: "#ece6d6" }}>Riftbound Trainer</div>
      <div style={{ fontSize: 32, color: "#9ea7a8" }}>
        Play matches, build decks and practice the Riftbound card game.
      </div>
    </div>,
    size,
  );
}
