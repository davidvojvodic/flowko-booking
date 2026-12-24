import handler from "@calcom/app-store/paypal/api/webhook";
import { whenAppEnabled } from "@calcom/web/lib/flowko/whenAppEnabled";

export const config = {
  api: {
    bodyParser: false,
  },
};

export default whenAppEnabled("paypal", handler); // Flowko U38
