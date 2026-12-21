import { Container, injectable } from 'inversify';
import { RunHandler, type IRunHandler } from './handlers/run.handler.js';
import {
  CloudFormationRepository,
  type ICloudFormationRepository
} from './repositories/cloudformation.repository.js';
import {
  SqliteRunRepository,
  type IRunRepository
} from './repositories/sqlite-run.repository.js';
import {
  LiveUpdateRepository,
  type ILiveUpdateRepository
} from './repositories/live-update.repository.js';
import {
  NodeProcessRepository,
  type IProcessRepository
} from './repositories/node-process.repository.js';
import {
  RunListService,
  type IRunListService
} from './services/run-list.service.js';
import { ACTIONS_RUN_LIST_TOKENS } from './tokens.js';
import type { IClock, IRunListConfig } from './types.js';

export { loadConfig } from './utils/instance-boundary.js';

@injectable()
class SystemClock implements IClock {
  now(): Date {
    return new Date();
  }
}

export type RunListApp = {
  close(): void;
  handler: IRunHandler;
  service: IRunListService;
  liveUpdates: ILiveUpdateRepository;
  config: IRunListConfig;
};

export const createApp = (
  config: IRunListConfig,
  clock: IClock = new SystemClock()
): RunListApp => {
  const container = new Container();
  container
    .bind<IRunListConfig>(ACTIONS_RUN_LIST_TOKENS.Config)
    .toConstantValue(config);
  container.bind<IClock>(ACTIONS_RUN_LIST_TOKENS.Clock).toConstantValue(clock);
  container
    .bind<IProcessRepository>(ACTIONS_RUN_LIST_TOKENS.ProcessRepository)
    .to(NodeProcessRepository);
  container
    .bind<ICloudFormationRepository>(
      ACTIONS_RUN_LIST_TOKENS.CloudFormationRepository
    )
    .to(CloudFormationRepository);
  container
    .bind<IRunRepository>(ACTIONS_RUN_LIST_TOKENS.RunRepository)
    .to(SqliteRunRepository)
    .inSingletonScope();
  container
    .bind<ILiveUpdateRepository>(ACTIONS_RUN_LIST_TOKENS.LiveUpdateRepository)
    .to(LiveUpdateRepository)
    .inSingletonScope();
  container
    .bind<IRunListService>(ACTIONS_RUN_LIST_TOKENS.RunListService)
    .to(RunListService);
  container
    .bind<IRunHandler>(ACTIONS_RUN_LIST_TOKENS.RunHandler)
    .to(RunHandler);
  return {
    close: () =>
      container
        .get<IRunRepository>(ACTIONS_RUN_LIST_TOKENS.RunRepository)
        .close(),
    handler: container.get<IRunHandler>(ACTIONS_RUN_LIST_TOKENS.RunHandler),
    service: container.get<IRunListService>(
      ACTIONS_RUN_LIST_TOKENS.RunListService
    ),
    liveUpdates: container.get<ILiveUpdateRepository>(
      ACTIONS_RUN_LIST_TOKENS.LiveUpdateRepository
    ),
    config
  };
};
