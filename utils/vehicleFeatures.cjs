function normalizeVehicleFeatures(features) {
const allowedFeatures = new Set([
      "Bluetooth",
      "Apple CarPlay",
      "Android Auto",
      "Backup camera",
      "Air conditioning",
      "USB charging",
      "Cruise control",
      "Adaptive cruise control",
      "Keyless entry",
      "Push-button start",
      "Navigation",
      "Heated seats",
      "Blind spot monitoring",
      "Parking sensors",
      "Remote start",
      "Sunroof",
      "Leather seats",
      "Third-row seating"
    ]);

    const vehicleFeatures = Array.isArray(features)
      ? [...new Set(features.filter(
          feature => allowedFeatures.has(feature)
        ))]
      : [];
  return vehicleFeatures;
}

module.exports = { normalizeVehicleFeatures };
