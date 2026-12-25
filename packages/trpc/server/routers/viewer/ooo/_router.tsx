import authedProcedure from "../../../procedures/authedProcedure";
import { router } from "../../../trpc";
import { flowkoCalScreensGuard } from "../flowko/calScreensGuard"; // Flowko U27
import { ZOutOfOfficeInputSchema } from "./outOfOfficeCreateOrUpdate.schema";
import { ZOutOfOfficeEntriesListSchema } from "./outOfOfficeEntriesList.schema";
import { ZOutOfOfficeDelete } from "./outOfOfficeEntryDelete.schema";

export const oooRouter = router({
  outOfOfficeCreateOrUpdate: authedProcedure
    .use(flowkoCalScreensGuard) // Flowko U27, U40: FORBIDDEN when the Cal screens are closed
    .input(ZOutOfOfficeInputSchema)
    .mutation(async ({ ctx, input }) => {
      const handler = (await import("./outOfOfficeCreateOrUpdate.handler")).outOfOfficeCreateOrUpdate;
      return handler({ ctx, input });
    }),
  outOfOfficeEntryDelete: authedProcedure
    .use(flowkoCalScreensGuard) // Flowko U27, U40: FORBIDDEN when the Cal screens are closed
    .input(ZOutOfOfficeDelete)
    .mutation(async ({ ctx, input }) => {
      const handler = (await import("./outOfOfficeEntryDelete.handler")).outOfOfficeEntryDelete;
      return handler({ ctx, input });
    }),
  outOfOfficeEntriesList: authedProcedure.input(ZOutOfOfficeEntriesListSchema).query(async (opts) => {
    const handler = (await import("./outOfOfficeEntriesList.handler")).outOfOfficeEntriesList;
    return handler(opts);
  }),
  outOfOfficeReasonList: authedProcedure.query(async () => {
    const handler = (await import("./outOfOfficeReasons.handler")).outOfOfficeReasonList;
    return handler();
  }),
});
