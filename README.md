# Calorie counter

A personal calorie counter for iPhone, installed from Safari with Share > Add to Home Screen.

- Scan barcodes, or type the number, and log a portion
- Quick calories, custom foods and exercise
- Calculated calorie and protein targets, with protein, carbs and fat for each day
- Search of about 8,000 everyday foods with vitamins and minerals, kept in the app so searches stay on the device
- A calendar of logged days, which also opens past days
- Backup to a file, and restore
- The log is stored only on the device. A barcode lookup sends just the barcode to Open Food Facts.

Calories left = target - eaten + half of exercise.

## Develop

    npm install
    npm run dev
    npm test
    npm run build

The camera needs a secure (https) address, or localhost.

The everyday foods come from [USDA FoodData Central](https://fdc.nal.usda.gov) (SR Legacy April 2018 and Foundation Foods
October 2026), which is public domain. `tools/build-foods.mjs` rebuilds `src/data/foods.json` from its downloads.

Product data comes from [Open Food Facts](https://world.openfoodfacts.org), under the Open Database License.
