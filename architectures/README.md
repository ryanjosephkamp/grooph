# Built-in architectures

Each [net](../docs/nets.md) opens as a diagram you can edit. Use its id to read the outline or save a copy.

```sh
grooph template list
grooph template show transformer
grooph template use transformer --name "Translation" --out translation.grooph-net.json
grooph image translation.grooph-net.json --open dec-layer --out decoder.svg
```

## [Image classifier](cnn-classifier.grooph-net.json)

`cnn-classifier` · 19 blocks · 17 links · [Light](pictures/cnn-classifier.svg) · [Dark](pictures/cnn-classifier.dark.svg) · [Mermaid](mermaid/cnn-classifier.mmd)

Two convolution stages turn a grayscale image into 16 small feature maps. Follow the logits to the loss during training or through softmax to see the probability of each digit.

- [Gradient-Based Learning Applied to Document Recognition](https://doi.org/10.1109/5.726791), LeCun et al., 1998

## [Denoising diffusion](diffusion-loop.grooph-net.json)

`diffusion-loop` · 13 blocks · 19 links · [Light](pictures/diffusion-loop.svg) · [Dark](pictures/diffusion-loop.dark.svg) · [Mermaid](mermaid/diffusion-loop.mmd)

Training teaches the U-Net to predict the noise added to a clean image. To sample, start with Gaussian noise and follow the return arrow until the last step gives a clean image.

- [Denoising Diffusion Probabilistic Models](https://arxiv.org/abs/2006.11239), Ho et al., 2020, Algorithms 1 and 2

## [GPT-2 small](gpt-decoder.grooph-net.json)

`gpt-decoder` · 22 blocks · 23 links · [Light](pictures/gpt-decoder.svg) · [Dark](pictures/gpt-decoder.dark.svg) · [Mermaid](mermaid/gpt-decoder.mmd)

GPT-2 predicts the next token from the tokens to its left. Trace the two shortcuts around the normalization and the operation that follows it. At inference, each new token extends the sequence.

- [Language Models are Unsupervised Multitask Learners](https://cdn.openai.com/better-language-models/language_models_are_unsupervised_multitask_learners.pdf), Radford et al., 2019
- [Improving Language Understanding by Generative Pre-Training](https://cdn.openai.com/research-covers/language-unsupervised/language_understanding_paper.pdf), Radford et al., 2018

## [Retrieval-augmented generation](rag-pipeline.grooph-net.json)

`rag-pipeline` · 10 blocks · 11 links · [Light](pictures/rag-pipeline.svg) · [Dark](pictures/rag-pipeline.dark.svg) · [Mermaid](mermaid/rag-pipeline.mmd)

This pipeline looks up passages before answering a question. Follow the question to both the search and the prompt, and notice that the two embedding blocks share weights. Lewis et al. used separate query and document encoders, froze the document encoder, and marginalized a BART generator’s predictions over the retrieved passages.

- [Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://arxiv.org/abs/2005.11401), Lewis et al., 2020

## [ResNet blocks](resnet-block.grooph-net.json)

`resnet-block` · 38 blocks · 35 links · [Light](pictures/resnet-block.svg) · [Dark](pictures/resnet-block.dark.svg) · [Mermaid](mermaid/resnet-block.mmd)

A residual block learns a change to its input. Compare the identity shortcuts on the outside with the middle projection, which halves the image width and height while doubling the channels.

- [Deep Residual Learning for Image Recognition](https://arxiv.org/abs/1512.03385), He et al., 2015, Figures 2 and 5

## [Transformer](transformer.grooph-net.json)

`transformer` · 77 blocks · 69 links · [Light](pictures/transformer.svg) · [Dark](pictures/transformer.dark.svg) · [Mermaid](mermaid/transformer.mmd)

The encoder reads the input sequence, and the decoder predicts the next output token. Follow the keys and values from the encoder to every decoder layer. Open the decoder’s masked attention and then its scaled dot-product attention to see where the mask hides future tokens.

- [Attention Is All You Need](https://arxiv.org/abs/1706.03762), Vaswani et al., 2017, Figure 1

## [U-Net](unet.grooph-net.json)

`unet` · 64 blocks · 58 links · [Light](pictures/unet.svg) · [Dark](pictures/unet.dark.svg) · [Mermaid](mermaid/unet.mmd)

U-Net assigns a class to each pixel in the center of an image. Follow each horizontal skip to see how the decoder recovers detail from the encoder. The two convolutions at each level shrink the image, so the copied features need a crop.

- [U-Net: Convolutional Networks for Biomedical Image Segmentation](https://arxiv.org/abs/1505.04597), Ronneberger et al., 2015, Figure 1

## [Variational autoencoder](vae.grooph-net.json)

`vae` · 19 blocks · 22 links · [Light](pictures/vae.svg) · [Dark](pictures/vae.dark.svg) · [Mermaid](mermaid/vae.mmd)

The encoder describes each image by a distribution, and the decoder turns a draw from it back into pixels. Trace the two branches of the loss. To generate a new image, start at the prior and use only the decoder.

- [Auto-Encoding Variational Bayes](https://arxiv.org/abs/1312.6114), Kingma and Welling, 2013

After editing a net, run `node scripts/architectures-index.mjs` from the repository root with core built.
