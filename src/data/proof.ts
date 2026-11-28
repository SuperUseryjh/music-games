/** e 无理数的 26 步证明（Fourier / Maclaurin 展开），用 LaTeX 源书写。
 *  第二关正好 416 个拐 = 26×16，每 16 拐 Write 出一步。
 *  整数性链：q n! e 与 q n! S_n 均为整数，故 M∈Z；
 *  尾项用 ∏ 因子严格放缩与几何级数得到 0<M<1，矛盾。 */

export function proofSteps(): string[][] {
                return [
                    ['\\text{命题：}\\;e\\notin\\mathbb{Q}'],
                    ['\\text{反设}\\;e=\\frac{p}{q},\\quad p,q\\in\\mathbb{Z}_{>0}'],
                    ['\\text{取}\\;n=q+1\\;\\Rightarrow\\;n\\ge2'],
                    ['e=\\sum_{k=0}^{\\infty}\\frac{1}{k!}\\quad(\\text{Maclaurin})'],
                    ['S_n=\\sum_{k=0}^{n}\\frac{1}{k!},\\quad R_n=e-S_n'],
                    ['R_n=\\sum_{k=n+1}^{\\infty}\\frac{1}{k!}>0'],
                    ['M=q\\,n!\\,R_n'],
                    ['q\\,n!\\,e=p\\,n!\\in\\mathbb{Z}'],
                    ['q\\,n!\\,S_n=q\\sum_{k=0}^{n}\\frac{n!}{k!}'],
                    ['0\\le k\\le n:\\;\\frac{n!}{k!}=\\prod_{m=k+1}^{n}m\\in\\mathbb{Z}'],
                    ['q\\,n!\\,S_n\\in\\mathbb{Z}'],
                    ['M=q\\,n!(e-S_n)\\in\\mathbb{Z}'],
                    ['M>0'],
                    ['R_n=\\frac{1}{(n+1)!}(1+\\frac{1}{n+2}',
                        '+\\frac{1}{(n+2)(n+3)}+\\cdots)'],
                    ['\\forall j\\ge1:\\;\\prod_{\\ell=1}^{j}(n+1+\\ell)',
                        '>(n+1)^{j}'],
                    ['\\frac{1}{(n+1+j)!}<\\frac{1}{(n+1)!}',
                        '\\left(\\frac{1}{n+1}\\right)^{j}\\quad(j\\ge1)'],
                    ['0<r=\\frac{1}{n+1}<1'],
                    ['R_n=\\sum_{j=0}^{\\infty}\\frac{1}{(n+1+j)!}',
                        '<\\frac{1}{(n+1)!}\\sum_{j=0}^{\\infty}r^{j}'],
                    ['\\sum_{j=0}^{\\infty}r^{j}=\\frac{1}{1-r}=\\frac{n+1}{n}'],
                    ['R_n<\\frac{1}{(n+1)!}\\cdot\\frac{n+1}{n}=\\frac{1}{n\\,n!}'],
                    ['M=q\\,n!\\,R_n<\\frac{q}{n}'],
                    ['n=q+1\\;\\Rightarrow\\;\\frac{q}{n}<1'],
                    ['0<M<1'],
                    ['\\mathbb{Z}\\cap(0,1)=\\varnothing'],
                    ['M\\in\\mathbb{Z}\\cap(0,1)\\;\\text{矛盾，反设不成立}'],
                    ['\\therefore\\;e\\notin\\mathbb{Q}']
                ];
            }
