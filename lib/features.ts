// Switches for parts of the app that are built but not offered yet.
// Set a flag to true to bring the feature back for everyone. The code is untouched.
export const features = {
  // Backup and restore of exams between computers (menu, Import/Export buttons and /api/transfer).
  transfer: false,
} as const
