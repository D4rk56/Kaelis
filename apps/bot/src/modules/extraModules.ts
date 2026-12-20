import type { BotModule } from '../core/BotClient.js';
import { communicationModule } from './communication/index.js';
import { engagementModule } from './engagement/index.js';
import { logsModule } from './logs/index.js';
import { reportsModule } from './reports/index.js';
import { rolesModule } from './roles/index.js';
import { securityModule } from './security/index.js';
import { utilitiesModule } from './utilities/index.js';

export const extraModules: BotModule[] = [
  securityModule,
  reportsModule,
  communicationModule,
  rolesModule,
  engagementModule,
  utilitiesModule,
  logsModule,
];
