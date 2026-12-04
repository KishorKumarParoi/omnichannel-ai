import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TECH_STACK_CATEGORIES, type TechCategoryId } from '../data/landingData';
import { RevealSection } from './MotionPrimitives';
import { TechLogo } from './TechLogos';

export function TechStackSection() {
  const [activeCategory, setActiveCategory] = useState<TechCategoryId>('ai');
  const current =
    TECH_STACK_CATEGORIES.find((cat) => cat.id === activeCategory) ?? TECH_STACK_CATEGORIES[0];

  return (
    <section id="tech-stack" className="dark w-full bg-navy-deep text-white py-16 md:py-24">
      <div className="max-w-[1320px] mx-auto px-4 md:px-10 lg:px-20">
        <RevealSection>
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 md:mb-12 gap-6">
            <div>
              <div className="caption-3 uppercase tracking-[0.12em] text-mint mb-3">
                Towards Innovation · Engineering Stack
              </div>
              <h2 className="heading-2 text-white max-w-[680px]">
                Skilled in proven stacks{' '}
                <span className="text-mint">built for scale.</span>
              </h2>
            </div>

            <p className="body-3 text-outline-variant max-w-md">{current.headline}</p>
          </div>

          <Tabs
            value={activeCategory}
            onValueChange={(value) => setActiveCategory(value as TechCategoryId)}
            className="gap-6"
          >
            <TabsList
              aria-label="Technology stack categories"
              className="flex-wrap h-auto w-full justify-start gap-2 bg-transparent p-0"
            >
              {TECH_STACK_CATEGORIES.map((category) => (
                <TabsTrigger
                  key={category.id}
                  value={category.id}
                  className="flex-none bg-navy-panel border border-border-dark text-outline-variant hover:text-white hover:border-mint/50 data-active:border-mint data-active:bg-mint data-active:text-ink-dark"
                >
                  {category.label}
                </TabsTrigger>
              ))}
            </TabsList>

            <Separator className="bg-border-dark" />

            <TabsContent value={activeCategory}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
                {current.items.map((item) => (
                  <Card
                    key={item.name}
                    className="bg-navy-panel ring-border-dark hover:ring-mint/60 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5"
                  >
                    <CardContent className="flex items-center gap-4">
                      <div className="size-12 rounded-xl bg-navy-elevated border border-border-dark flex items-center justify-center shrink-0">
                        <TechLogo name={item.name} />
                      </div>
                      <div>
                        <div className="title-3 text-white">{item.name}</div>
                        <div className="caption-2 text-outline-variant">{item.role}</div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </TabsContent>
          </Tabs>
        </RevealSection>
      </div>
    </section>
  );
}
