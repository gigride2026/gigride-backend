const axios = require("axios");

async function validateVehicleCatalog(make, model, year) {
  const cleanMake = String(make ?? "").trim();
  const cleanModel = String(model ?? "").trim();
  const cleanYear = Number(year);

  if (
    !cleanMake ||
    !cleanModel ||
    !Number.isInteger(cleanYear) ||
    cleanYear < 1980 ||
    cleanYear > new Date().getFullYear() + 2
  ) {
    throw new Error("Invalid vehicle year, make, or model.");
  }

  const url =
    "https://vpic.nhtsa.dot.gov/api/vehicles/" +
    `GetModelsForMakeYear/make/${encodeURIComponent(cleanMake)}` +
    `/modelyear/${cleanYear}?format=json`;

  const { data } = await axios.get(url, {
    timeout: 10000,
  });

  if (!Array.isArray(data?.Results)) {
    throw new Error("Vehicle catalog returned an invalid response.");
  }

  const match = data.Results.find(
    item =>
      String(item.Make_Name).trim().toLowerCase() ===
        cleanMake.toLowerCase() &&
      String(item.Model_Name).trim().toLowerCase() ===
        cleanModel.toLowerCase()
  );

  if (!match) {
    throw new Error(
      "Please select a valid vehicle make and model for the selected year."
    );
  }

  return {
    make: match.Make_Name,
    model: match.Model_Name,
    year: cleanYear,
  };
}

module.exports = { validateVehicleCatalog };
