import type { MetadataRoute } from "next"
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Соломон Суд",
    short_name: "Соломон",
    lang: "uk",
    start_url: "/",
    display: "standalone",
    scope: "/",
    theme_color: "#193B60",
    background_color: "#F2F8F7",
    icons: [192, 512].map((size) => ({
      src: `/icon-${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  }
}
