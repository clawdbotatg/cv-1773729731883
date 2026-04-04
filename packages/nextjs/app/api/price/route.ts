import { NextResponse } from "next/server";
import { getCLAWDAmountForPayment } from "~~/lib/payments";

export async function GET() {
  try {
    const data = await getCLAWDAmountForPayment();
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
