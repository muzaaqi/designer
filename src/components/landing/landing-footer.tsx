import { GlobeIcon, MessageSquareIcon } from 'lucide-react'
import { BrandLogo } from '@/components/landing/brand-logo'
import { buttonVariants } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from 'cn'

export function LandingFooter() {
  return (
    <footer id="about" className="bg-navy-dark pt-16 pb-8 text-white">
      <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
        <div className="grid grid-cols-1 gap-10 pb-14 sm:grid-cols-2 lg:grid-cols-[1.8fr_repeat(4,1fr)] lg:gap-12">
          <div>
            <BrandLogo light />
            <p className="mt-6 mb-5 max-w-[260px] text-xs leading-[1.8] text-white/55">
              Mewujudkan ruang yang lebih personal melalui kolaborasi dengan
              desainer interior independen terbaik Indonesia.
            </p>
            <div className="flex gap-2">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <a
                      href="#top"
                      aria-label="Portofolio Ruang Desain"
                      className={cn(
                        buttonVariants({
                          variant: 'outline-dark',
                          size: 'icon',
                          shape: 'pill',
                        }),
                        'text-beige',
                      )}
                    />
                  }
                >
                  <GlobeIcon />
                </TooltipTrigger>
                <TooltipContent>Katalog Ruang Desain</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <a
                      href="mailto:hello@ruangdesain.id"
                      aria-label="Hubungi Ruang Desain"
                      className={cn(
                        buttonVariants({
                          variant: 'outline-dark',
                          size: 'icon',
                          shape: 'pill',
                        }),
                        'text-beige',
                      )}
                    />
                  }
                >
                  <MessageSquareIcon />
                </TooltipTrigger>
                <TooltipContent>Kirim pesan ke tim kami</TooltipContent>
              </Tooltip>
            </div>
          </div>

          <div className="flex flex-col items-start gap-3">
            <h3 className="font-sans text-[10px] font-semibold tracking-[0.15em] text-beige uppercase">
              Sitemap
            </h3>
            <a
              href="#designers"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              Find Designers
            </a>
            <a
              href="#how"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              How It Works
            </a>
            <a
              href="#services"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              Deliverables
            </a>
            <a
              href="#about"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              About Us
            </a>
          </div>

          <div className="flex flex-col items-start gap-3">
            <h3 className="font-sans text-[10px] font-semibold tracking-[0.15em] text-beige uppercase">
              Browse by Room
            </h3>
            <a
              href="#rooms"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              Living Room
            </a>
            <a
              href="#rooms"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              Bedroom
            </a>
            <a
              href="#rooms"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              Kitchen &amp; Dining
            </a>
            <a
              href="#rooms"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              Home Office
            </a>
          </div>

          <div className="flex flex-col items-start gap-3">
            <h3 className="font-sans text-[10px] font-semibold tracking-[0.15em] text-beige uppercase">
              Legal
            </h3>
            <a
              href="#how"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              Kebijakan Privasi
            </a>
            <a
              href="#how"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              Syarat Layanan
            </a>
            <a
              href="#how"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              Perlindungan Escrow
            </a>
          </div>

          <div className="flex flex-col items-start gap-3">
            <h3 className="font-sans text-[10px] font-semibold tracking-[0.15em] text-beige uppercase">
              Contact
            </h3>
            <a
              href="mailto:hello@ruangdesain.id"
              className="text-xs text-white/55 transition-colors hover:text-white"
            >
              hello@ruangdesain.id
            </a>
            <span className="text-xs text-white/55">+62 21 5088 2024</span>
            <span className="text-xs text-white/55">Jakarta, Indonesia</span>
          </div>
        </div>

        <Separator tone="dark" />

        <div className="flex flex-col justify-between gap-2 pt-6 text-[11px] text-white/40 sm:flex-row">
          <span>© 2026 Ruang Desain. All rights reserved.</span>
          <span>Made with intention in Indonesia.</span>
        </div>
      </div>
    </footer>
  )
}
