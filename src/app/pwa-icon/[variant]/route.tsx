import { ImageResponse } from "next/og";
import { BRAND_PRIMARY } from "@/lib/site-metadata";

const ICON_PATH =
  "M16 10h19.5c9.8 0 16.5 5.8 16.5 14.8 0 6.6-3.7 11.6-9.6 13.6L53 54h-10.7l-9.4-12.1H25.2V54H16V10zm9.2 8.2v13.8h9.2c5.2 0 8.2-2.5 8.2-6.9 0-4.4-3-6.9-8.2-6.9h-9.2z";

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=31536000, immutable",
};

type VariantConfig = {
  size: number;
  glyphSize: number;
  background: string;
  borderRadius: number;
};

const VARIANTS: Record<string, VariantConfig> = {
  "192.png": {
    size: 192,
    glyphSize: 118,
    background: BRAND_PRIMARY,
    borderRadius: 36,
  },
  "512.png": {
    size: 512,
    glyphSize: 316,
    background: BRAND_PRIMARY,
    borderRadius: 96,
  },
  "maskable-512.png": {
    size: 512,
    // Keep the glyph inside the central 60% safe zone for Android adaptive icons.
    glyphSize: 256,
    background: BRAND_PRIMARY,
    borderRadius: 0,
  },
  "badge-72.png": {
    size: 72,
    glyphSize: 56,
    background: "transparent",
    borderRadius: 0,
  },
};

export async function GET(
  _req: Request,
  context: { params: Promise<{ variant: string }> },
) {
  const { variant } = await context.params;
  const config = VARIANTS[variant];
  if (!config) {
    return new Response("Not found", { status: 404 });
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: config.background,
          borderRadius: config.borderRadius,
        }}
      >
        <svg
          width={config.glyphSize}
          height={config.glyphSize}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d={ICON_PATH} fill="#FFFFFF" />
        </svg>
      </div>
    ),
    {
      width: config.size,
      height: config.size,
      headers: CACHE_HEADERS,
    },
  );
}
