import handler from "@calcom/app-store/alby/api/webhook";
import { whenAppEnabled } from "@calcom/web/lib/flowko/whenAppEnabled";

export const config = {
  api: {
    bodyParser: false,
  },
};

export default whenAppEnabled("alby", handler); // Flowko U38
