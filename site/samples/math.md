# Heat on a wire

The temperature $u(x,t)$ along a thin wire follows the heat equation:

$$
\frac{\partial u}{\partial t} = \alpha \, \frac{\partial^2 u}{\partial x^2}
$$

With both ends held at zero, the solution is a sum of decaying sine waves:

$$
u(x,t) = \sum_{n=1}^{\infty} b_n \, \sin\!\left(\frac{n\pi x}{L}\right) e^{-\alpha (n\pi/L)^2 t}
$$

where each coefficient comes from the starting temperature $f(x)$:

$$
b_n = \frac{2}{L} \int_0^L f(x)\,\sin\!\left(\frac{n\pi x}{L}\right)\,dx
$$

Inline math sits in the sentence: the first mode decays at rate $\alpha\pi^2/L^2$, so doubling $L$ makes it four times slower.

```math
\begin{pmatrix} a & b \ c & d \end{pmatrix}^{-1}
= \frac{1}{ad - bc} \begin{pmatrix} d & -b \ -c & a \end{pmatrix}
```
