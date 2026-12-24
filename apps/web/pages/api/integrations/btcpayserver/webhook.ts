import handler from "@calcom/app-store/btcpayserver/api/webhook";
import { whenAppEnabled } from "@calcom/web/lib/flowko/whenAppEnabled";

export const config = {
  api: {
    bodyParser: false,
  },
};

export default whenAppEnabled("btcpayserver", handler); // Flowko U38
