import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DATASET_KEYS = new Set(['schemaVersion', 'datasetVersion', 'consent', 'modelVersions', 'cases']);
const CASE_KEYS = new Set(['id', 'consent', 'cohorts', 'labels', 'predictions']);
export const PHOTO_EVALUATION_COHORTS = Object.freeze([
  'lighting',
  'camera',
  'skinToneSelfReported',
  'hairStyle',
  'headCovering',
  'ageBand',
  'faceOcclusion',
  'jpegQuality',
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function validatePhotoModelEvaluationDataset(dataset) {
  assert(dataset && typeof dataset === 'object' && !Array.isArray(dataset), 'Dataset must be a JSON object.');
  assert(Object.keys(dataset).every((key) => DATASET_KEYS.has(key)), 'Dataset contains unsupported fields. Store annotation metadata only; never include photo files or URLs.');
  assert(dataset.schemaVersion === 1, 'schemaVersion must equal 1.');
  assert(typeof dataset.datasetVersion === 'string' && dataset.datasetVersion.trim(), 'datasetVersion is required.');
  assert(dataset.consent && dataset.consent.allParticipantsConsented === true, 'All participants must have explicitly consented to evaluation use.');
  assert(dataset.consent.guardianConsentForMinors === true, 'Guardian consent is required for minors.');
  assert(dataset.modelVersions && typeof dataset.modelVersions === 'object' && !Array.isArray(dataset.modelVersions) && Object.keys(dataset.modelVersions).length > 0, 'modelVersions are required for reproducibility.');
  assert(Array.isArray(dataset.cases) && dataset.cases.length > 0, 'At least one labeled case is required.');

  for (const [index, item] of dataset.cases.entries()) {
    const expectedAlgorithmKeys = dataset.cases[0] && dataset.cases[0].labels ? Object.keys(dataset.cases[0].labels).sort() : []; 
    assert(item && typeof item === 'object' && !Array.isArray(item), 'Case ' + (index + 1) + ' must be an object.');
    assert(Object.keys(item).every((key) => CASE_KEYS.has(key)), 'Case ' + (index + 1) + ' contains unsupported fields. Raw photos, paths and URLs are not accepted.');
    assert(typeof item.id === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(item.id), 'Case ' + (index + 1) + ' needs a pseudonymous ID.');
    assert(item.consent === true, 'Case ' + item.id + ' is missing individual consent.');
    assert(item.cohorts && typeof item.cohorts === 'object' && !Array.isArray(item.cohorts), 'Case ' + item.id + ' is missing cohort annotations.');
    for (const cohort of PHOTO_EVALUATION_COHORTS) {
      assert(typeof item.cohorts[cohort] === 'string' && item.cohorts[cohort].trim(), 'Case ' + item.id + ' is missing cohort "' + cohort + '".');
    }
    assert(item.labels && typeof item.labels === 'object' && !Array.isArray(item.labels), 'Case ' + item.id + ' is missing gold labels.');
    assert(item.predictions && typeof item.predictions === 'object' && !Array.isArray(item.predictions), 'Case ' + item.id + ' is missing model predictions.');
    const labelKeys = Object.keys(item.labels).sort();
    const predictionKeys = Object.keys(item.predictions).sort();
    assert(JSON.stringify(labelKeys) === JSON.stringify(expectedAlgorithmKeys), 'Every case must include the same algorithm keys; use null when a label or prediction is unavailable.');
    assert(labelKeys.length > 0 && JSON.stringify(labelKeys) === JSON.stringify(predictionKeys), 'Case ' + item.id + ' must have matching label and prediction keys.');
    for (const key of labelKeys) {
      assert(item.labels[key] === null || typeof item.labels[key] === 'boolean', 'Case ' + item.id + ': gold label "' + key + '" must be boolean or null (not assessable).');
      assert(item.predictions[key] === null || typeof item.predictions[key] === 'boolean', 'Case ' + item.id + ': prediction "' + key + '" must be boolean or null (model unavailable).');
    }
  }
  return true;
}

function wilson(successes, total, z = 1.96) {
  if (!total) return null;
  const p = successes / total;
  const z2 = z * z;
  const denominator = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denominator;
  const margin = z * Math.sqrt((p * (1 - p) / total) + (z2 / (4 * total * total))) / denominator;
  return { lower: Math.max(0, center - margin), upper: Math.min(1, center + margin) };
}

function summarize(rows, minSampleSize, minPositive, minNegative) {
  const eligible = rows.filter((row) => row.actual !== null);
  const scored = eligible.filter((row) => row.predicted !== null);
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  for (const row of scored) {
    if (row.actual && row.predicted) tp += 1;
    else if (!row.actual && row.predicted) fp += 1;
    else if (row.actual && !row.predicted) fn += 1;
    else tn += 1;
  }
  const positive = tp + fn;
  const negative = fp + tn;
  const sensitivity = positive ? tp / positive : null;
  const specificity = negative ? tn / negative : null;
  const precision = tp + fp ? tp / (tp + fp) : null;
  const balancedAccuracy = sensitivity !== null && specificity !== null
    ? (sensitivity + specificity) / 2
    : null;
  return {
    n: scored.length,
    eligibleCases: eligible.length,
    notAssessableGold: rows.length - eligible.length,
    unavailablePredictions: eligible.length - scored.length,
    modelCoverage: eligible.length ? scored.length / eligible.length : null,
    tp,
    fp,
    fn,
    tn,
    positiveCases: positive,
    negativeCases: negative,
    precision,
    recall: sensitivity,
    sensitivity,
    specificity,
    balancedAccuracy,
    falsePositiveRate: negative ? fp / negative : null,
    falseNegativeRate: positive ? fn / positive : null,
    fpr95Wilson: wilson(fp, negative),
    fnr95Wilson: wilson(fn, positive),
    adequateSample: scored.length >= minSampleSize && positive >= minPositive && negative >= minNegative,
  };
}

export function buildPhotoModelEvaluationReport(dataset, {
  minCohortSize = 100,
  minPositiveCases = 30,
  minNegativeCases = 30,
} = {}) {
  validatePhotoModelEvaluationDataset(dataset);
  const algorithmNames = [...new Set(dataset.cases.flatMap((item) => Object.keys(item.labels)))].sort();
  const algorithms = {};

  for (const algorithm of algorithmNames) {
    const rows = dataset.cases
      .filter((item) => Object.hasOwn(item.labels, algorithm))
      .map((item) => ({
        actual: item.labels[algorithm],
        predicted: item.predictions[algorithm],
        cohorts: item.cohorts,
      }));
    const overall = summarize(rows, minCohortSize, minPositiveCases, minNegativeCases);
    const cohorts = {};
    for (const dimension of PHOTO_EVALUATION_COHORTS) {
      const values = [...new Set(rows.map((row) => row.cohorts[dimension]))].sort();
      cohorts[dimension] = Object.fromEntries(values.map((value) => [
        value,
        summarize(rows.filter((row) => row.cohorts[dimension] === value), minCohortSize, minPositiveCases, minNegativeCases),
      ]));
    }
    const cohortAdequacy = Object.fromEntries(
      Object.entries(cohorts).map(([dimension, groups]) => [
        dimension,
        Object.values(groups).every(group => group.adequateSample),
      ])
    );
    algorithms[algorithm] = {
      overall,
      cohorts,
      readiness: {
        overallAdequate: overall.adequateSample,
        cohortAdequacy,
        allCohortsAdequate: Object.values(cohortAdequacy).every(Boolean),
      },
    };
  }

  const overallAdequate = Object.values(algorithms).every(item => item.readiness.overallAdequate);
  const allCohortsAdequate = Object.values(algorithms).every(item => item.readiness.allCohortsAdequate);
  const calibrationReady = overallAdequate && allCohortsAdequate;

  return {
    schemaVersion: 1,
    datasetVersion: dataset.datasetVersion,
    modelVersions: dataset.modelVersions,
    totalCases: dataset.cases.length,
    minimums: {
      cohortSize: minCohortSize,
      positiveCases: minPositiveCases,
      negativeCases: minNegativeCases,
    },
    algorithms,
    calibrationReadiness: {
      ready: calibrationReady,
      overallAdequate,
      allCohortsAdequate,
      status: calibrationReady ? 'eligible-for-human-review' : 'insufficient-representative-sample',
      reason: calibrationReady
        ? 'All configured overall and cohort sample minimums are met. This only permits a documented human calibration review; it does not automatically change production thresholds.'
        : 'At least one overall model sample or cohort is below the minimum. Keep production thresholds unchanged and treat subgroup rates as descriptive only.',
    },
    interpretation: 'Rates are proportions, not percentages. A null rate means its denominator is zero. Groups below sample minimums are descriptive only and must not be used to claim comparable accuracy. Adequate sample size permits human review only; it never automatically updates production thresholds.',
  };
}

async function runCli() {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: npm run evaluate:photo-model -- ./consented-photo-evaluation.json');
    process.exitCode = 2;
    return;
  }
  const dataset = JSON.parse(readFileSync(resolve(inputPath), 'utf8'));
  const report = buildPhotoModelEvaluationReport(dataset);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await runCli();
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exitCode = 1;
  }
}
