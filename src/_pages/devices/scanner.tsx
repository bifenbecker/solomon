"use client"

import { Scanner, setZXingModuleOverrides } from "@yudiel/react-qr-scanner"

setZXingModuleOverrides({ locateFile: () => "/api/devices/reader" })

export default function DeviceScanner({
  onScan,
  onError,
}: {
  onScan: (value: string) => void
  onError: () => void
}) {
  return (
    <Scanner
      sound={false}
      formats={["qr_code"]}
      onScan={(results) => {
        if (results[0]) onScan(results[0].rawValue)
      }}
      onError={onError}
    />
  )
}
