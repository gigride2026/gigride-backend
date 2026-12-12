const axios = require("axios");

function clean(value) {
  return String(value ?? "").trim() || null;
}

function positiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0
    ? number
    : null;
}

async function decodeVehicleVin(input) {
  const vin = String(input ?? "").trim().toUpperCase();

  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
    throw new Error("Enter a valid 17-character VIN.");
  }

  const { data } = await axios.get(
    `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValuesExtended/${vin}`,
    {
      params: { format: "json" },
      timeout: 10000,
    }
  );

  const decoded = data?.Results?.[0];

  if (
    !decoded ||
    String(decoded.ErrorCode).trim() !== "0" ||
    !clean(decoded.Make) ||
    !clean(decoded.Model) ||
    !positiveInteger(decoded.ModelYear)
  ) {
    throw new Error("VIN could not be fully decoded.");
  }

  const displacement = Number(decoded.DisplacementL);

  return {
    vin,
    make: clean(decoded.Make),
    model: clean(decoded.Model),
    year: positiveInteger(decoded.ModelYear),
    trim: clean(decoded.Trim) || clean(decoded.Series),
    transmission: clean(decoded.TransmissionStyle),
    fuel_type: clean(decoded.FuelTypePrimary),
    drive_type: clean(decoded.DriveType),
    body_type: clean(decoded.BodyClass),
    engine_size:
      Number.isFinite(displacement) && displacement > 0
        ? `${Number(displacement.toFixed(1))}L`
        : null,
    engine_cylinders: positiveInteger(decoded.EngineCylinders),
    seating_capacity: positiveInteger(decoded.Seats),
    vin_decoded: true,
    vin_decode_source: "nhtsa_vpic",
    vin_decoded_at: new Date().toISOString(),
  };
}

module.exports = { decodeVehicleVin };
