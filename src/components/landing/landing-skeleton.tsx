import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

export function LandingSkeleton() {
  return (
    <div aria-busy="true" aria-label="Sedang memuat halaman Ruang Desain">
      <header className="border-b border-white/10 bg-navy-dark">
        <div className="mx-auto flex h-19 w-full max-w-295 items-center justify-between px-4 sm:px-6">
          <Skeleton surface="dark" className="h-8 w-28" />
          <div className="hidden gap-4 md:flex">
            <Skeleton surface="dark" className="h-5 w-16" />
            <Skeleton surface="dark" className="h-5 w-14" />
            <Skeleton surface="dark" className="h-5 w-18" />
            <Skeleton surface="dark" className="h-5 w-22" />
            <Skeleton surface="dark" className="h-5 w-16" />
          </div>
          <div className="flex gap-2">
            <Skeleton surface="dark" className="h-9 w-20" />
            <Skeleton surface="dark" className="h-9 w-32" />
          </div>
        </div>
      </header>

      <section className="bg-navy-dark py-12 lg:py-16">
        <div className="mx-auto grid w-full max-w-295 grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:gap-16">
          <div className="flex flex-col gap-5 lg:col-span-6">
            <Skeleton surface="dark" className="h-14 w-full max-w-lg" />
            <Skeleton surface="dark" className="h-14 w-4/5 max-w-md" />
            <Skeleton surface="dark" className="h-16 w-full max-w-md" />
            <Skeleton surface="dark" className="mt-2 h-12 w-48" />
          </div>
          <Skeleton
            surface="dark"
            shape="arch"
            className="h-85 w-full sm:h-105 lg:col-span-6 lg:h-130"
          />
        </div>
      </section>

      <section className="bg-background py-20">
        <div className="mx-auto w-full max-w-295 px-4 sm:px-6">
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
