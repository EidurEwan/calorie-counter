# Calorie counter

A personal calorie counter for iPhone, installed from Safari with Share > Add to Home Screen.

- Scan barcodes, or type the number, and log a portion
- Quick calories, custom foods and exercise
- Calculated calorie and protein targets, with protein, carbs and fat for each day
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

Product data comes from [Open Food Facts](https://world.openfoodfacts.org), under the Open Database License.
