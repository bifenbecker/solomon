import createNextIntlPlugin from "next-intl/plugin"

const config = {
  output: process.env.SOLOMON_STANDALONE === "1" ? "standalone" : undefined,
  agentRules: false,
  poweredByHeader: false,
  devIndicators: false,
  serverExternalPackages: ["pg", "pg-boss", "casbin", "web-push", "unzipper", "@aws-sdk/client-s3"],
  experimental: { cpus: 2, agentUpgrade: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value:
              "camera=(self), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)",
          },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        ],
      },
    ]
  },
}
export default createNextIntlPlugin("./src/_app/i18n.ts")(config)
