export type CaseItem = {
  id: string
  number: string
  court: string
  judge: string
  category: string
  stage: string
  proceeding: string
  tags: string[]
  parties: string | null
  tracking: boolean
  registryAt: string | null
  createdAt: string
  joinedAt: string
  updatedAt: string
  archivedAt: string | null
  deletedAt: string | null
  role: "lead" | "lawyer" | "client"
  nextHearing: string | null
  nextDeadline: string | null
  leadName: string
  manualFields: string[]
}

export type Member = {
  userId: string
  name: string
  role: CaseItem["role"]
  fingerprints: string[]
  status: "pending" | "active"
  requestUpdatedAt: string | null
}

export type RequestVerification = {
  userId: string
  name: string
  role: "lawyer" | "client"
  requestUpdatedAt: string
  fingerprints: string[]
  confirmation: "none" | "lead" | "requester" | "both"
  leadId: string
  leadName: string
  leadFingerprints: string[]
}
