export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getAuthSecret } = await import("./src/server/config")
    try {
      getAuthSecret()
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Invalid runtime settings")
      process.exit(1)
    }
  }
}
