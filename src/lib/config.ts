// Central place for clinic-facing configuration, sourced from env with
// sensible demo defaults so the app runs out of the box.

export const clinic = {
  get name() {
    return process.env.CLINIC_NAME || "Saylani Care Clinic";
  },
  get address() {
    return process.env.CLINIC_ADDRESS || "Gulshan-e-Iqbal, Karachi";
  },
  get phone() {
    return process.env.CLINIC_PHONE || "+92 300 0000000";
  },
  get emergencyNumber() {
    return process.env.EMERGENCY_NUMBER || "1122";
  },
  get ambulanceNumber() {
    return process.env.AMBULANCE_NUMBER || process.env.EMERGENCY_NUMBER || "1122";
  },
};
