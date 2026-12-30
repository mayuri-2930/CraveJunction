import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 38, background: "#e65335", color: "#fff7e9", fontSize: 88, fontWeight: 900, letterSpacing: -10, fontFamily: "sans-serif" }}>
      CJ
    </div>,
    size,
  );
}
