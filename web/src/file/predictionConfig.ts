import { copyText, downloadJson } from './download'
import {
  PREDICTION_CONFIG_FILENAME,
  serializePredictionConfig,
  type PredictionConfig,
} from '../types/predictionConfig'

export function downloadPredictionConfig(config: PredictionConfig): void {
  downloadJson(PREDICTION_CONFIG_FILENAME, config)
}

export async function copyPredictionConfig(config: PredictionConfig): Promise<boolean> {
  return copyText(serializePredictionConfig(config))
}
