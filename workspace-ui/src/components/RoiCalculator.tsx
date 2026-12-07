import { CalendarCheck2, CheckCircle2, DollarSign, TrendingUp } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AnimatedNumber } from '@/components/ui/animated-number';
import { Badge } from '@/components/ui/badge';
import { BorderBeam } from '@/components/ui/border-beam';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Separator } from '@/components/ui/separator';
import { Slider } from '@/components/ui/slider';

interface RoiCalculatorProps {
  calls: number;
  ticket: number;
  onCallsChange: (val: number) => void;
  onTicketChange: (val: number) => void;
  onOpenReportModal: () => void;
}

export function RoiCalculator({
  calls,
  ticket,
  onCallsChange,
  onTicketChange,
  onOpenReportModal,
}: RoiCalculatorProps) {
  const rescuedBookings = Math.round(calls * 0.168);
  const monthlyRevenue = rescuedBookings * ticket;
  const hoursSaved = Math.round((calls * 4.5) / 60);

  return (
    <section
      id="roi-calculator"
      className="w-full scroll-mt-20 bg-muted"
    >
      <Separator />
      <div className="mx-auto max-w-7xl px-6 py-16 lg:px-12 lg:py-24">
        <div className="mb-10 max-w-2xl">
          <div className="caption-3 mb-2 tracking-wider text-brand-orange uppercase">
            AI ROI Calculator
          </div>
          <h2 className="heading-2 text-foreground">
            Calculate your missed call &amp; DM recovery
          </h2>
          <p className="body-6 mt-2 text-muted-foreground sm:text-base">
            Practices miss up to 28% of incoming booking requests during peak rushes and after
            hours. Adjust the sliders below to estimate your reclaimed monthly revenue.
          </p>
        </div>

        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
          <Card className="rounded-3xl p-6 sm:p-8 lg:col-span-6">
            <CardContent className="flex flex-col gap-6 p-0">
              <FieldGroup className="gap-6">
                <Field>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor="calls-slider" className="text-xs font-semibold sm:text-sm">
                      Estimated Inbound Calls &amp; Inquiries / Month
                    </FieldLabel>
                    <Badge variant="info" className="px-3 py-1 font-mono text-sm font-semibold tabular-nums">
                      <AnimatedNumber value={calls} suffix=" calls" />
                    </Badge>
                  </div>
                  <Slider
                    id="calls-slider"
                    aria-label="Estimated Inbound Calls and Inquiries per Month"
                    min={100}
                    max={3000}
                    step={50}
                    value={calls}
                    onValueChange={(val) => onCallsChange(val as number)}
                  />
                  <div className="caption-5 flex justify-between text-muted-foreground tabular-nums">
                    <span>100</span>
                    <span>1,500</span>
                    <span>3,000+</span>
                  </div>
                </Field>

                <Field>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor="ticket-slider" className="text-xs font-semibold sm:text-sm">
                      Average Booking / Ticket Value ($)
                    </FieldLabel>
                    <Badge variant="info" className="px-3 py-1 font-mono text-sm font-semibold tabular-nums">
                      <AnimatedNumber
                        value={ticket}
                        format={{ style: 'currency', currency: 'USD', maximumFractionDigits: 0 }}
                      />
                    </Badge>
                  </div>
                  <Slider
                    id="ticket-slider"
                    aria-label="Average Booking or Ticket Value"
                    min={30}
                    max={1000}
                    step={10}
                    value={ticket}
                    onValueChange={(val) => onTicketChange(val as number)}
                  />
                  <div className="caption-5 flex justify-between text-muted-foreground tabular-nums">
                    <span>$30</span>
                    <span>$500</span>
                    <span>$1,000</span>
                  </div>
                </Field>
              </FieldGroup>

              <Alert variant="warning">
                <CheckCircle2 />
                <AlertDescription className="text-xs">
                  Based on a 16.8% after hours recovery benchmark across omnichannel clinics.
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-6">
            <Card className="rounded-3xl p-6">
              <CardHeader className="flex flex-row items-center justify-between p-0 pb-2">
                <CardTitle className="caption-3 text-muted-foreground uppercase">
                  Rescued Bookings
                </CardTitle>
                <CalendarCheck2 className="size-5 text-brand-orange" />
              </CardHeader>
              <CardContent className="p-0">
                <div className="font-display text-4xl font-bold tracking-tight text-brand-orange tabular-nums">
                  <AnimatedNumber value={rescuedBookings} prefix="+" />
                </div>
                <div className="caption-3 mt-2 flex items-center gap-1 text-status-success">
                  <TrendingUp className="size-4" /> +16.8% volume lift
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-3xl p-6">
              <CardHeader className="flex flex-row items-center justify-between p-0 pb-2">
                <CardTitle className="caption-3 text-muted-foreground uppercase">
                  Monthly Revenue Lift
                </CardTitle>
                <DollarSign className="size-5 text-status-success" />
              </CardHeader>
              <CardContent className="p-0">
                <div className="font-display text-4xl font-bold tracking-tight text-brand-orange tabular-nums">
                  <AnimatedNumber
                    value={monthlyRevenue}
                    prefix="+"
                    format={{ style: 'currency', currency: 'USD', maximumFractionDigits: 0 }}
                  />
                </div>
                <div className="caption-5 mt-2 text-muted-foreground">
                  recaptured bookings / mo
                </div>
              </CardContent>
            </Card>

            <Card className="dark relative overflow-hidden rounded-3xl border border-white/10 bg-on-surface p-6 text-white shadow-md ring-0 sm:col-span-2">
              <BorderBeam size={220} duration={7} borderWidth={2} colorFrom="#ff7a00" colorTo="#38bdf8" />
              <CardContent className="flex flex-col justify-between gap-4 p-0 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <span className="caption-3 tracking-wider text-brand-orange uppercase">
                    Staff Capacity Reclaimed
                  </span>
                  <div className="mt-0.5 font-display text-xl font-bold leading-snug tracking-tight text-white text-balance tabular-nums sm:text-2xl">
                    <AnimatedNumber value={hoursSaved} />
                    <span> Front Desk Hours / Week</span>
                  </div>
                  <p className="mt-1 text-xs text-white/75">
                    Eliminate routine availability checks and voicemail follow ups.
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={onOpenReportModal}
                  className="button-sm w-fit shrink-0 rounded-full px-5"
                >
                  Claim your ROI
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
      <Separator />
    </section>
  );
}
