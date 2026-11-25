import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

export function LandingSkeleton() {
  return (
    <div aria-busy="true" aria-label="Memuat beranda Ruang Desain">
      <header className="border-b border-white/10 bg-navy-dark">
        <div className="mx-auto flex h-[76px] w-full max-w-[1180px] items-center justify-between px-4 sm:px-6">
          <Skeleton surface="dark" className="h-8 w-28" />
          <div className="hidden gap-4 lg:flex">
            <Skeleton surface="dark" className="h-5 w-24" />
            <Skeleton surface="dark" className="h-5 w-24" />
            <Skeleton surface="dark" className="h-5 w-24" />
            <Skeleton surface="dark" className="h-5 w-20" />
          </div>
          <div className="flex gap-2">
            <Skeleton surface="dark" className="h-9 w-20" />
            <Skeleton surface="dark" className="h-9 w-32" />
          </div>
        </div>
      </header>

      <section className="bg-navy-dark py-12 lg:py-16">
        <div className="mx-auto grid w-full max-w-[1180px] grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-[0.93fr_1.07fr] lg:gap-16">
          <div className="flex flex-col gap-5">
            <Skeleton surface="dark" className="h-6 w-56" />
            <Skeleton surface="dark" className="h-14 w-full max-w-lg" />
            <Skeleton surface="dark" className="h-14 w-4/5 max-w-md" />
            <Skeleton surface="dark" className="h-16 w-full max-w-md" />
            <Skeleton surface="dark" className="mt-2 h-12 w-48" />
          </div>
          <Skeleton
            surface="dark"
            shape="arch"
            className="h-[340px] w-full sm:h-[420px] lg:h-[520px]"
          />
        </div>
      </section>

      <section className="bg-background py-20">
        <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
          <div className="mb-10 flex flex-col gap-3">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-10 w-80 max-w-full" />
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <Card key={idx} variant="media-top">
                <Skeleton className="h-56 w-full" />
                <CardHeader>
                  <div className="flex items-center gap-3">
                    <Skeleton shape="circle" className="size-10" />
                    <div className="flex flex-1 flex-col gap-2">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-44" />
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex gap-2">
                    <Skeleton className="h-5 w-16" />
                    <Skeleton className="h-5 w-20" />
                  </div>
                  <Skeleton className="h-4 w-36" />
                </CardContent>
                <CardFooter>
                  <Skeleton className="h-9 w-full" />
                </CardFooter>
              </Card>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
